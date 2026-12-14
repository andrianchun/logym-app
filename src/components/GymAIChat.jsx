import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { doc, setDoc, deleteDoc, getDocs, collection, addDoc, query, orderBy, limit, serverTimestamp } from 'firebase/firestore';
import { Send, Square, X, Check, Loader2, Dumbbell, Menu, Plus, MessageSquare, Trash2, Bookmark, ChevronDown, ChevronRight } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { buildSystemPrompt, summarizeWorkoutLogs, summarizeHealthAndRecovery, summarizeBiometrics, summarizeActivePrograms, summarizeFavoriteProgram, needsPersonalContext, needsAppHelpContext, APP_HELP_REFERENCE, chatWithAI, AI_MODELS, getAvailableModels, getProviderStatus, checkOverallAIStatus, generateOfflineAiReply } from '../utils/aiAgent';
import { fetchExercisesFromApi, pickRelevantExercises } from '../utils/exerciseDbApi';
import renderMiniMarkdown from '../utils/miniMarkdown';
import { db } from '../firebase';
import { cleanFirestoreData } from '../utils/historySync';
import { useWakeLock } from '../hooks/useWakeLock';
import { lastChatSessionKey, pickInitialSessionId, pickSessionsForLocalCache } from '../utils/chatSessions';

// Baca cache lokal secara sinkron supaya chat langsung terbuka di sesi terakhir (tanpa menunggu cloud).
const readLocalChat = (uid) => {
    try {
        const raw = localStorage.getItem(uid ? `lyfit_ai_sessions_${uid}` : 'lyfit_ai_sessions_guest');
        const list = raw ? JSON.parse(raw) : [];
        const id = pickInitialSessionId(list, localStorage.getItem(lastChatSessionKey(uid)));
        return { list, id, msgs: list.find((s) => s.id === id)?.messages || [] };
    } catch {
        return { list: [], id: null, msgs: [] };
    }
};

const sendBackgroundNotification = async (title, body) => {
    try {
        if (Capacitor.isNativePlatform()) {
            await LocalNotifications.schedule({
                notifications: [
                    {
                        id: Math.floor(Math.random() * 100000) + 5000,
                        title: title || 'Coach Logy',
                        body: body ? (body.length > 120 ? body.slice(0, 117) + '...' : body) : 'Jawaban analisismu sudah siap!',
                        schedule: { at: new Date(Date.now() + 100) },
                        sound: 'beep.wav',
                        smallIcon: 'ic_stat_logym',
                        extra: { type: 'logy_chat' },
                    },
                ],
            });
        } else if (typeof window !== 'undefined' && 'Notification' in window) {
            if (Notification.permission === 'granted') {
                new Notification(title || 'Coach Logy', {
                    body: body ? (body.length > 120 ? body.slice(0, 117) + '...' : body) : 'Jawaban analisismu sudah siap!',
                    icon: '/icon-192.png',
                });
            } else if (Notification.permission === 'default') {
                Notification.requestPermission().then((perm) => {
                    if (perm === 'granted') {
                        new Notification(title || 'Coach Logy', {
                            body: body ? (body.length > 120 ? body.slice(0, 117) + '...' : body) : 'Jawaban analisismu sudah siap!',
                            icon: '/icon-192.png',
                        });
                    }
                });
            }
        }
    } catch (e) {
        console.warn('Gagal kirim notifikasi AI background Logym:', e);
    }
};

const THINKING_PHASES = ['Membaca riwayat latihanmu...', 'Menganalisis progress mingguan...', 'Menyusun jawaban...'];

import { FAQ_ITEMS } from '../utils/faqData';

// Jaring pengaman sisi client — instruksi prompt gak selalu 100% dipatuhi AI, jadi
// redundansi kayak "Full Body Gainz 3 Hari" atau "SEN: Day 1: Power & Strength" tetap
// dibersihkan di sini biar UI-nya konsisten apa pun yang di-generate.
const cleanPlanName = (name) => (name || '')
    .replace(/\s*[\(\-–]?\s*\d+\s*(hari|x\s*\/?\s*minggu|x\s*seminggu|days?)\s*\)?\s*$/i, '')
    .trim();

const cleanRoutineName = (name) => (name || '')
    .replace(/^(day|hari)\s*\d+\s*[:\-–]\s*/i, '')
    .trim();

export default function GymAIChat({
    isOpen,
    onClose,
    t,
    theme = 'dark',
    lang,
    userApiKeys,
    userProfile,
    history,
    exerciseLibrary,
    programs,
    activePlanIds,
    plateauInsights = [],
    logyPersona = 'santai',
    logyCustomInstruction = '',
    logyMemory = [],
    setLogyMemory,
    onUnreadChange,
    onAcceptProgram,
    user,
    keyStatuses,
    setKeyStatuses,
    setShowSettings,
    setConfirmModal,
    avatarOrigin = null,  // { x, y } posisi tengah avatar di layar
    lomealToday = null,
    lomealTargets = null,
    readiness = null,
    activityTargets = null,
}) {
    const [initialChat] = useState(() => readLocalChat(user?.uid));
    const [messages, setMessages] = useState(initialChat.msgs);
    const [input, setInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [expandedRoutines, setExpandedRoutines] = useState(() => new Set());
    const [thinkingPhaseIdx, setThinkingPhaseIdx] = useState(0);
    const messagesEndRef = useRef(null);
    const inputRef = useRef(null);
    const isSendingRef = useRef(false);
    const abortControllerRef = useRef(null);

    // Refs mirror isOpen/activeSessionId so the async handleSend closure always reads
    // the CURRENT value (not what it was when the request started) — needed to detect
    // "user closed the chat / switched sessions while a reply was still generating".
    const isOpenRef = useRef(isOpen);
    useEffect(() => { isOpenRef.current = isOpen; }, [isOpen]);

    const { requestWakeLock, releaseWakeLock } = useWakeLock();

    useEffect(() => {
        if (isLoading) {
            requestWakeLock();
        } else {
            releaseWakeLock();
        }
    }, [isLoading, requestWakeLock, releaseWakeLock]);

    // Phase state machine — guarantees both open AND close animations fire reliably
    // closed → opening (mount, scale=0) → open (scale=1) → closing (scale=0) → closed (unmount)
    const [phase, setPhase] = useState('closed');
    const phaseTimer = useRef(null);

    useEffect(() => {
        if (isOpen) {
            const orig = document.body.style.overflow;
            document.body.style.overflow = 'hidden';
            return () => {
                document.body.style.overflow = orig;
            };
        }
    }, [isOpen]);

    useEffect(() => {
        clearTimeout(phaseTimer.current);
        if (isOpen) {
            setPhase('opening');
            setIsSidebarOpen(false);
            // Selalu langsung muat sesi aktif atau sesi terakhir yang tersedia
            if (sessions.length > 0) {
                const target = sessions.find((s) => s.id === activeSessionId) || sessions[0];
                if (target) {
                    if (target.id !== activeSessionId) setActiveSessionId(target.id);
                    setMessages(target.messages || []);
                    if (target.unread) {
                        setSessions((prev) => prev.map((s) => (s.id === target.id ? { ...s, unread: false } : s)));
                    }
                }
            }
            phaseTimer.current = setTimeout(() => {
                setPhase('open');
                setTimeout(() => scrollToBottom('auto'), 50);
            }, 20);
        } else {
            setPhase('closing');
            phaseTimer.current = setTimeout(() => setPhase('closed'), 320);
        }
        return () => clearTimeout(phaseTimer.current);
    }, [isOpen]);

    const [sessions, setSessions] = useState(initialChat.list);
    const [activeSessionId, setActiveSessionId] = useState(initialChat.id);
    const [isSidebarOpen, setIsSidebarOpen] = useState(false);
    const activeSessionIdRef = useRef(activeSessionId);
    useEffect(() => { activeSessionIdRef.current = activeSessionId; }, [activeSessionId]);
    const sessionsRef = useRef(sessions);
    sessionsRef.current = sessions;
    const uidRef = useRef(user?.uid);
    uidRef.current = user?.uid;

    // Baseline serialization per session id — what's currently believed to be saved in
    // Firestore. Only sessions whose JSON differs from this get written, so editing one
    // session never rewrites every other session, and re-loading never re-triggers a write.
    const lastSavedSessionsRef = useRef({});

    // Cloud is the source of truth (survives logout/reinstall/device switch); localStorage is
    // just a fast local cache. Guests (no uid) never touch Firestore — local-only, as before.
    useEffect(() => {
        const uid = user?.uid;
        if (!uid) {
            const saved = localStorage.getItem('lyfit_ai_sessions_guest');
            let loaded = [];
            if (saved) { try { loaded = JSON.parse(saved); } catch (e) {} }
            lastSavedSessionsRef.current = {};
            setSessions(loaded);
            let preferredGuest = null;
            try { preferredGuest = localStorage.getItem(lastChatSessionKey(null)); } catch { /* diabaikan */ }
            const guestId = pickInitialSessionId(loaded, activeSessionIdRef.current || preferredGuest);
            const guestPicked = loaded.find((s) => s.id === guestId) || null;
            setActiveSessionId(guestPicked ? guestPicked.id : null);
            setMessages(guestPicked ? guestPicked.messages || [] : []);
            return;
        }

        const sessionsKey = `lyfit_ai_sessions_${uid}`;
        const oldChatKey = `lyfit_ai_chat_${uid}`;
        let cancelled = false;

        (async () => {
            let loadedSessions = [];
            try {
                const snap = await getDocs(query(collection(db, 'logym_users', uid, 'ai_sessions'), orderBy('updatedAt', 'desc'), limit(50)));
                loadedSessions = snap.docs.map(d => d.data());
            } catch (err) {
                console.warn('Gagal memuat sesi chat dari cloud, pakai cache lokal:', err);
            }
            if (cancelled) return;

            if (loadedSessions.length === 0) {
                // Belum ada apa pun di cloud (belum pernah dipakai, atau baru pertama kali sejak
                // fitur sync ini ada) — pakai cache lokal, lalu unggah sekali sebagai migrasi.
                const savedSessions = localStorage.getItem(sessionsKey);
                if (savedSessions) {
                    try { loadedSessions = JSON.parse(savedSessions); } catch (e) {}
                }
                if (loadedSessions.length === 0) {
                    const oldChat = localStorage.getItem(oldChatKey);
                    if (oldChat) {
                        try {
                            const oldMessages = JSON.parse(oldChat);
                            if (oldMessages && oldMessages.length > 0) {
                                loadedSessions = [{ id: 'migrated-session', title: 'Obrolan Sebelumnya', messages: oldMessages, updatedAt: Date.now() }];
                                localStorage.removeItem(oldChatKey);
                            }
                        } catch (e) {}
                    }
                }
                loadedSessions.forEach(s => {
                    setDoc(doc(db, 'logym_users', uid, 'ai_sessions', s.id), cleanFirestoreData(s)).catch(err => console.warn('Migrasi sesi chat ke cloud gagal:', err));
                });
            }

            const baseline = {};
            loadedSessions.forEach(s => { baseline[s.id] = JSON.stringify(s); });
            lastSavedSessionsRef.current = baseline;

            const currentLocal = sessionsRef.current || [];
            const mergedMap = new Map();
            loadedSessions.forEach(s => mergedMap.set(s.id, s));
            currentLocal.forEach(localS => {
                const remoteS = mergedMap.get(localS.id);
                if (!remoteS || (localS.updatedAt || 0) > (remoteS.updatedAt || 0) || (localS.messages?.length || 0) > (remoteS.messages?.length || 0)) {
                    mergedMap.set(localS.id, localS);
                }
            });
            const mergedSessions = Array.from(mergedMap.values()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

            setSessions(mergedSessions);
            if (mergedSessions.length > 0) {
                let preferredId = null;
                try { preferredId = localStorage.getItem(lastChatSessionKey(uid)); } catch { /* diabaikan */ }
                const pickedId = pickInitialSessionId(mergedSessions, activeSessionIdRef.current || preferredId);
                const picked = mergedSessions.find((s) => s.id === pickedId) || null;
                setActiveSessionId(picked ? picked.id : null);
                setMessages(picked ? picked.messages || [] : []);
                try {
                    localStorage.setItem(sessionsKey, JSON.stringify(pickSessionsForLocalCache(mergedSessions, picked?.id, 3)));
                } catch (err) {
                    console.warn('[GymAIChat] Gagal menyimpan cache awal sesi ke localStorage:', err);
                }
            } else {
                setActiveSessionId(null);
                setMessages([]);
            }
        })();

        return () => { cancelled = true; };
    }, [user?.uid]);

    const isInitialMount = useRef(true);

    const flushSessionsToCloud = useCallback((targetUid, sessionList) => {
        if (!targetUid || !Array.isArray(sessionList)) return;
        const baseline = lastSavedSessionsRef.current || {};
        const newBaseline = {};
        const currentIds = new Set();

        sessionList.forEach(s => {
            currentIds.add(s.id);
            const json = JSON.stringify(s);
            newBaseline[s.id] = json;
            if (baseline[s.id] === json) return; // tidak berubah sejak save terakhir
            setDoc(doc(db, 'logym_users', targetUid, 'ai_sessions', s.id), cleanFirestoreData(s)).catch(err => console.error('Sync sesi chat gagal:', err));
        });

        Object.keys(baseline).forEach(id => {
            if (!currentIds.has(id)) {
                deleteDoc(doc(db, 'logym_users', targetUid, 'ai_sessions', id)).catch(err => console.error('Hapus sesi chat cloud gagal:', err));
            }
        });

        lastSavedSessionsRef.current = newBaseline;
    }, []);

    useEffect(() => {
        const handleFlush = () => flushSessionsToCloud(uidRef.current, sessionsRef.current);
        window.addEventListener('pagehide', handleFlush);
        return () => {
            window.removeEventListener('pagehide', handleFlush);
            handleFlush();
        };
    }, [flushSessionsToCloud]);

    useEffect(() => {
        if (isInitialMount.current) {
            isInitialMount.current = false;
            return;
        }
        const uid = user?.uid || 'guest';
        const sessionsKey = `lyfit_ai_sessions_${uid}`;
        if (sessions.length > 0) {
            try {
                // Batasi cache lokal hanya 3 sesi terakhir agar tidak memakan kuota 5MB localStorage.
                // Firestore adalah SSOT yang menyimpan seluruh riwayat sesi chat secara lengkap.
                const localTrimmed = pickSessionsForLocalCache(sessions, activeSessionId, 3);
                localStorage.setItem(sessionsKey, JSON.stringify(localTrimmed));
            } catch (err) {
                console.warn('[GymAIChat] Gagal menyimpan cache sesi ke localStorage (kuota penuh?):', err);
            }
        } else {
            try { localStorage.removeItem(sessionsKey); } catch { /* diabaikan */ }
        }

        if (!user?.uid) return; // guest sessions stay local-only

        // Debounced + diffed, same shape as the rest of the app's Firestore sync — only turns
        // into a write when a session actually changed since the last save, never on every
        // streaming token (sessions[] is only touched at message-send/message-complete, not
        // per-chunk — see handleSend).
        const timer = setTimeout(() => {
            flushSessionsToCloud(user.uid, sessions);
        }, 2000);

        return () => clearTimeout(timer);
    }, [sessions, activeSessionId, user?.uid, flushSessionsToCloud]);

    // Ingat sesi terakhir yang dibuka (jangan ditimpa null saat "Chat Baru" kosong).
    useEffect(() => {
        if (!activeSessionId) return;
        try { localStorage.setItem(lastChatSessionKey(user?.uid), activeSessionId); } catch { /* kuota penuh: diabaikan */ }
    }, [activeSessionId, user?.uid]);

    // Lift "is there anything unread" up to App.jsx so the floating avatar can badge itself,
    // even while this whole panel is scaled to 0 / not visibly open.
    useEffect(() => {
        onUnreadChange?.(sessions.some(s => s.unread));
    }, [sessions, onUnreadChange]);

    // Proactive plateau insights (rule-based, from App.jsx) get delivered into ONE dedicated,
    // color-coded session — reused for every future insight until the user deletes it, at
    // which point the next insight starts a fresh one. Delivery happens independent of whether
    // this panel is open, so the badge is accurate even if the user never opens the floating bubble.
    const lastDeliveredInsightKeyRef = useRef(null);
    useEffect(() => {
        const top = plateauInsights?.[0];
        if (!top) return;
        const insightKey = `${top.name}_${top.weeks}_${top.maxWeight}`;
        if (lastDeliveredInsightKeyRef.current === insightKey) return;
        lastDeliveredInsightKeyRef.current = insightKey;

        const text = `Bro, **${top.name}** lu udah flat **${top.weeks} minggu** (top: ${top.maxWeight}kg). Kayaknya waktunya deload atau ganti variasi, gue bisa bantu!`;
        const aiMsg = { role: 'model', content: text, timestamp: Date.now() };

        const existingSession = (sessionsRef.current || []).find(s => s.origin === 'logy');
        if (existingSession && isOpenRef.current && activeSessionIdRef.current === existingSession.id) {
            setMessages(m => [...m, aiMsg]);
        }

        setSessions(prev => {
            const existing = prev.find(s => s.origin === 'logy');
            if (existing) {
                const updated = {
                    ...existing,
                    messages: [...existing.messages, aiMsg],
                    unread: !(isOpenRef.current && activeSessionIdRef.current === existing.id),
                    updatedAt: Date.now(),
                };
                return prev.map(s => s.id === existing.id ? updated : s);
            }
            const newSession = { id: 'logy_' + Date.now(), title: 'Coach Logy', origin: 'logy', unread: true, messages: [aiMsg], updatedAt: Date.now() };
            return [newSession, ...prev];
        });
    }, [plateauInsights]);

    // When the panel opens (any trigger — avatar tap, CTA, elsewhere), route straight into
    // the dedicated Logy session if it has something unread; otherwise leave whatever was
    // already active alone.
    const prevIsOpenRef = useRef(false);
    useEffect(() => {
        if (isOpen && !prevIsOpenRef.current) {
            const unreadSession = sessions.find(s => s.unread);
            if (unreadSession) {
                setActiveSessionId(unreadSession.id);
                setMessages(unreadSession.messages);
                setSessions(prev => prev.map(s => s.id === unreadSession.id ? { ...s, unread: false } : s));
                setIsSidebarOpen(false);
            }
        }
        prevIsOpenRef.current = isOpen;
    }, [isOpen, sessions]);

    // Rotating "what am I doing" phrase while waiting for the first token, replacing the
    // old separate "Coach sedang mengetik..." pill with something more informative.
    useEffect(() => {
        if (!isLoading) { setThinkingPhaseIdx(0); return; }
        const iv = setInterval(() => setThinkingPhaseIdx(i => Math.min(i + 1, THINKING_PHASES.length - 1)), 900);
        return () => clearInterval(iv);
    }, [isLoading]);

    const handleNewChat = () => {
        setActiveSessionId(null);
        setMessages([]);
        setIsSidebarOpen(false);
    };

    const handleFaqClick = (faq) => {
        if (isLoading || isSendingRef.current) return;
        let sid = activeSessionId;
        const userMsg = { role: 'user', content: faq.q, timestamp: Date.now() };
        const aiMsg = { role: 'model', content: faq.a, timestamp: Date.now() + 10 };

        setMessages(prev => [...prev, userMsg, aiMsg]);
        setTimeout(() => scrollToBottom(), 50);

        if (!sid) {
            sid = 'session_' + Date.now();
            setActiveSessionId(sid);
            setSessions(prev => [{
                id: sid,
                title: faq.q.slice(0, 30) + (faq.q.length > 30 ? '...' : ''),
                origin: 'user',
                messages: [userMsg, aiMsg],
                updatedAt: Date.now()
            }, ...prev]);
        } else {
            setSessions(prev => prev.map(s => {
                if (s.id === sid) {
                    return {
                        ...s,
                        title: s.messages.length === 0 ? faq.q.slice(0, 30) + (faq.q.length > 30 ? '...' : '') : s.title,
                        messages: [...s.messages, userMsg, aiMsg],
                        updatedAt: Date.now()
                    };
                }
                return s;
            }));
        }
    };

    const doDeleteChat = (id) => {
        if ((isLoading || isSendingRef.current) && activeSessionId === id) {
            abortControllerRef.current?.abort();
        }
        const deletingSession = sessions.find(s => s.id === id);
        if (deletingSession?.origin === 'logy') lastDeliveredInsightKeyRef.current = null;
        const updated = sessions.filter(s => s.id !== id);
        setSessions(updated);
        if (activeSessionId === id) {
            if (updated.length > 0) {
                setActiveSessionId(updated[0].id);
                setMessages(updated[0].messages);
            } else {
                handleNewChat();
            }
        }
    };

    const handleDeleteChat = (e, id) => {
        e.stopPropagation();

        if (setConfirmModal) {
            setConfirmModal({
                isOpen: true,
                title: 'Hapus Chat?',
                message: 'Apakah Anda yakin ingin menghapus obrolan ini? Tindakan ini tidak dapat dibatalkan.',
                confirmText: 'Ya, Hapus',
                cancelText: 'Batal',
                onConfirm: () => {
                    doDeleteChat(id);
                    setConfirmModal(prev => ({ ...prev, isOpen: false }));
                }
            });
        } else {
            doDeleteChat(id);
        }
    };

    const chatScrollRef = useRef(null);
    const scrollToBottom = (behavior = 'smooth') => {
        const el = chatScrollRef.current;
        if (!el) return;
        el.scrollTo({ top: el.scrollHeight, behavior });
    };

    // Ganti/muat sesi -> langsung di pesan paling bawah (tanpa animasi dari atas);
    // pesan baru di sesi yang sama -> scroll halus.
    const lastScrolledSessionRef = useRef(undefined);
    useLayoutEffect(() => {
        const sessionChanged = lastScrolledSessionRef.current !== activeSessionId;
        lastScrolledSessionRef.current = activeSessionId;
        if (sessionChanged) {
            scrollToBottom('auto');
            requestAnimationFrame(() => scrollToBottom('auto'));
            return;
        }
        scrollToBottom('smooth');
    }, [messages, isLoading, activeSessionId]);

    const handleSend = async () => {
        if (!input.trim() || isLoading || isSendingRef.current) return;
        isSendingRef.current = true;
        const controller = new AbortController();
        abortControllerRef.current = controller;

        // Preemptive check dihapus agar selalu mencoba backend proxy

        const userMsg = { role: 'user', content: input.trim(), timestamp: Date.now() };

        let currentSessionId = activeSessionId;
        if (!currentSessionId) {
            const words = input.trim().split(' ');
            const title = words.slice(0, 4).join(' ') + (words.length > 4 ? '...' : '');
            currentSessionId = 'session_' + Date.now();
            const newSession = { id: currentSessionId, title: title || 'Sesi Baru', messages: [userMsg], updatedAt: Date.now() };
            setSessions(prev => [newSession, ...prev]);
            setActiveSessionId(currentSessionId);
        } else {
            setSessions(prev => prev.map(s => s.id === currentSessionId ? { ...s, messages: [...s.messages, userMsg], updatedAt: Date.now() } : s));
        }

        setMessages(prev => [...prev, userMsg]);
        setInput('');
        if (inputRef.current) inputRef.current.style.height = 'auto';
        setIsLoading(true);

        // Rekam pertanyaan user ke inbox AI (jika cukup panjang) untuk kurasi FAQ
        // `user?.uid`, bukan `uid` telanjang. Identifier yang tidak pernah dideklarasikan MELEMPAR
        // ReferenceError begitu disentuh — jadi baris penjaga ini justru menjatuhkan seluruh chat
        // setiap kali user mengirim pertanyaan lebih dari 15 karakter.
        if (userMsg.content.length > 15 && user?.uid) {
            try {
                addDoc(collection(db, 'logym_ai_inbox'), cleanFirestoreData({
                    uid: user.uid,
                    email: userProfile?.email || 'unknown',
                    question: userMsg.content,
                    timestamp: serverTimestamp(),
                    isReviewed: false
                })).catch(e => console.error("Gagal merekam pertanyaan AI:", e));
            } catch (e) {
                // Abaikan error agar chat tetap berjalan
            }
        }

        // Declared outside try/catch so the catch block can still clean up the placeholder
        const tempId = 'temp_' + Date.now();

        try {
            // SELURUH library user, bukan 150 nama pertama, dan dengan otot + alatnya: tanpa itu
            // Logy tidak tahu latihan mana yang bisa saling menggantikan dan cuma mengulang nama
            // yang kebetulan ada di awal array.
            const exLibStr = exerciseLibrary
                .map(ex => `${ex.name} (${(ex.target || []).join('/') || '-'}, ${ex.equipment || '-'})`)
                .join('; ');

            // Katalog 873 gerakan cuma dilampirkan yang RELEVAN dengan pertanyaannya (±60 entri,
            // ~1-2k token). Mengirim semuanya boros; tidak mengirim apa pun bikin jawabannya
            // berputar di program yang itu-itu saja — keluhan aslinya.
            let extraCatalogStr = '';
            try {
                const kandidat = pickRelevantExercises(userMsg.content, await fetchExercisesFromApi());
                if (kandidat.length > 0) {
                    extraCatalogStr = kandidat
                        .map(ex => `${ex.name} (${(ex.target || []).join('/') || '-'}, ${ex.equipment || '-'})`)
                        .join('; ');
                }
            } catch (e) {
                // Katalog tambahan itu bonus — kalau gagal dimuat, chat tetap jalan dengan library user.
            }

            // Cuma tarik data pribadi (riwayat, kesehatan/tidur/nutrisi, biometrik, program aktif) kalau pesannya
            // memang kelihatan butuh itu — basa-basi atau pertanyaan umum di luar
            // program/progress user gak usah, biar hemat token. Default aman: kalau ragu,
            // tetap disertakan (lihat needsPersonalContext).
            const needsContext = needsPersonalContext(userMsg.content);
            const logsSummary = needsContext ? summarizeWorkoutLogs(history, exerciseLibrary, programs) : '';
            const healthRecoverySummary = needsContext ? summarizeHealthAndRecovery(history, userProfile, lomealToday, lomealTargets, readiness, activityTargets) : '';
            const activeProgramsSummary = needsContext ? summarizeActivePrograms(programs, activePlanIds) : '';
            const favoriteProgramSummary = needsContext ? summarizeFavoriteProgram(history) : '';
            // Referensi cara-pakai-app juga cuma nempel kalau pesannya kelihatan nanya soal fitur/navigasi app.
            const appHelpBlock = needsAppHelpContext(userMsg.content) ? APP_HELP_REFERENCE : '';
            const systemContent = buildSystemPrompt(userProfile, exLibStr, logsSummary, healthRecoverySummary, activeProgramsSummary, logyPersona, logyCustomInstruction, logyMemory, favoriteProgramSummary, appHelpBlock, extraCatalogStr, lang?.languageName || 'Indonesian');

            // Keep only last 10 real messages; local error/warning bubbles never go to the API
            const recentHistory = messages.filter(m => !m.isError && !m.isSystemWarning).slice(-10);

            // Construct full API messages
            const apiMessages = [
                { role: 'system', content: systemContent },
                ...recentHistory.map(m => ({ role: m.role, content: m.content })),
                { role: 'user', content: userMsg.content }
            ];

            // Buat placeholder sementara untuk efek mengetik (streaming)
            setMessages(prev => [...prev, { id: tempId, role: 'model', content: '', timestamp: Date.now() }]);

            // "Still viewing" is re-checked live (via refs) at every chunk and at completion —
            // if the user closes the panel or switches sessions mid-generation, we stop touching
            // the visible `messages` state and just deliver silently into `sessions` + flag unread.
            const isStillViewing = () => isOpenRef.current && activeSessionIdRef.current === currentSessionId;

            let streamedText = '';
            const reply = await chatWithAI(apiMessages, userApiKeys, setKeyStatuses, (chunk) => {
                streamedText += chunk;
                if (isStillViewing()) {
                    setMessages(prev => prev.map(m => m.id === tempId ? { ...m, content: streamedText } : m));
                }
            }, keyStatuses, controller.signal);

            if (!reply || !reply.trim()) {
                throw new Error('EMPTY_REPLY');
            }

            const aiMsg = { role: 'model', content: reply, timestamp: Date.now() };
            const stillViewing = isStillViewing() && (typeof document !== 'undefined' ? !document.hidden : true);
            if (isStillViewing()) {
                setMessages(prev => prev.map(m => m.id === tempId ? aiMsg : m));
            }
            setSessions(prev => prev.map(s => s.id === currentSessionId ? { ...s, messages: [...s.messages, aiMsg], updatedAt: Date.now(), unread: !stillViewing } : s));

            // Kirim notifikasi status bar jika user sedang minimize atau buka tab/aplikasi lain
            if (!stillViewing) {
                const plainSnippet = reply.replace(/[*_#`[\]()]/g, '').trim();
                sendBackgroundNotification('Coach Logy', plainSnippet || 'Jawaban program latihanmu sudah selesai disusun!');
            }
        } catch (err) {
            if (err?.name === 'AbortError' || controller.signal.aborted) {
                const partial = streamedText.trim();
                if (partial) {
                    const partialMsg = { role: 'model', content: partial, timestamp: Date.now() };
                    if (isOpenRef.current && activeSessionIdRef.current === currentSessionId) {
                        setMessages(prev => prev.map(m => m.id === tempId ? partialMsg : m));
                    }
                    setSessions(prev => prev.map(s => s.id === currentSessionId ? { ...s, messages: [...s.messages, partialMsg], updatedAt: Date.now() } : s));
                } else if (isOpenRef.current && activeSessionIdRef.current === currentSessionId) {
                    setMessages(prev => prev.filter(m => m.id !== tempId));
                }
                return;
            }
            console.error(err);
            const msgLower = (err?.message || '').toLowerCase();
            const errCode = err?.code || '';
            const isAuthError = errCode === 'unauthenticated' || errCode === 'functions/unauthenticated' || msgLower.includes('harus login') || msgLower.includes('unauthenticated');
            const isQuotaError = errCode === 'resource-exhausted' || errCode === 'functions/resource-exhausted' || msgLower.includes('quota') || msgLower.includes('rate_limit') || msgLower.includes('batas penggunaan') || (msgLower.includes('limit') && !msgLower.includes('failed to fetch'));
            const offlineFallbackText = generateOfflineAiReply(userMsg.content, { history, programs, userProfile, readiness, plateauInsights });

            let fallbackMsg = offlineFallbackText;
            if (isAuthError) {
                fallbackMsg = `Silakan masuk terlebih dahulu untuk memakai jalur AI server.\n\n${offlineFallbackText}`;
            } else if (isQuotaError) {
                fallbackMsg = `Server AI sedang sibuk/penuh limit kuota. Berikut panduan cepat:\n\n${offlineFallbackText}`;
            }

            const fallbackAiMsg = { role: 'model', content: fallbackMsg, timestamp: Date.now(), isOfflineFallback: true };
            const stillViewing = isOpenRef.current && activeSessionIdRef.current === currentSessionId;
            if (stillViewing) {
                setMessages(prev => [...prev.filter(m => m.id !== tempId), fallbackAiMsg]);
            }
            setSessions(prev => prev.map(s => s.id === currentSessionId ? { ...s, messages: [...s.messages, fallbackAiMsg], updatedAt: Date.now(), unread: !stillViewing } : s));
        } finally {
            if (abortControllerRef.current === controller) abortControllerRef.current = null;
            isSendingRef.current = false;
            setIsLoading(false);
        }
    };

    const handleSaveMemory = (text) => {
        if (!setLogyMemory) return;
        const trimmed = text.trim().slice(0, 160);
        setLogyMemory(prev => (prev || []).includes(trimmed) ? prev : [...(prev || []), trimmed]);
    };

    const autoResizeInput = () => {
        const el = inputRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = Math.min(el.scrollHeight, 128) + 'px';
    };

    // WhatsApp/Notion-style: Shift+Enter on a "- "/"* "/"1. " line continues the marker on
    // the next line (auto-incrementing numbers); Shift+Enter on an EMPTY marker line clears
    // it instead, ending the list. Plain Enter still sends (handled separately).
    const handleListContinuation = () => {
        const el = inputRef.current;
        if (!el) return false;
        const pos = el.selectionStart;
        const value = el.value;
        const lineStart = value.lastIndexOf('\n', pos - 1) + 1;
        const currentLine = value.slice(lineStart, pos);
        const ul = currentLine.match(/^(\s*)([-*])\s+(.*)$/);
        const ol = currentLine.match(/^(\s*)(\d+)\.\s+(.*)$/);

        if (ul) {
            const next = ul[3].trim() === ''
                ? value.slice(0, lineStart) + value.slice(pos)
                : value.slice(0, pos) + `\n${ul[1]}${ul[2]} ` + value.slice(pos);
            const caret = ul[3].trim() === '' ? lineStart : pos + `\n${ul[1]}${ul[2]} `.length;
            setInput(next);
            requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = caret; autoResizeInput(); });
            return true;
        }
        if (ol) {
            const marker = ol[3].trim() === '' ? '' : `\n${ol[1]}${parseInt(ol[2], 10) + 1}. `;
            const next = ol[3].trim() === ''
                ? value.slice(0, lineStart) + value.slice(pos)
                : value.slice(0, pos) + marker + value.slice(pos);
            const caret = ol[3].trim() === '' ? lineStart : pos + marker.length;
            setInput(next);
            requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = caret; autoResizeInput(); });
            return true;
        }
        return false;
    };

    const handleInputKeyDown = (e) => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSend();
            return;
        }
        if (e.key === 'Enter' && e.shiftKey) {
            if (handleListContinuation()) e.preventDefault();
        }
    };

    const renderMessageContent = (msg, msgIdx) => {
        if (msg.isError) {
            return <div className="text-red-400 text-sm">{msg.content}</div>;
        }

        if (msg.isSystemWarning) {
            return (
                <div className="flex flex-col gap-3">
                    <p className="text-sm">{msg.content}</p>
                    <button 
                        onClick={() => {
                            if (setShowSettings) setShowSettings('lanjutan');
                        }}
                        className="bg-blue-500 text-white font-bold text-xs py-2 px-4 rounded-xl self-start hover:bg-blue-600 active:scale-95 cursor-pointer relative z-50 pointer-events-auto"
                    >
                        Buka Pengaturan API
                    </button>
                </div>
            );
        }

        // Check for program proposal tags
        const tagStart = '<program_proposal>';
        const tagEnd = '</program_proposal>';
        
        let textPart = msg.content;
        let jsonPart = null;

        if (msg.content.includes(tagStart) && msg.content.includes(tagEnd)) {
            const startIndex = msg.content.indexOf(tagStart);
            const endIndex = msg.content.indexOf(tagEnd) + tagEnd.length;
            textPart = msg.content.substring(0, startIndex).trim();
            let jsonStr = msg.content.substring(startIndex + tagStart.length, msg.content.indexOf(tagEnd)).trim();
            
            // Clean up markdown code blocks if the AI accidentally added them
            jsonStr = jsonStr.replace(/```json/gi, '').replace(/```/g, '').trim();

            try {
                jsonPart = JSON.parse(jsonStr);
            } catch (e) {
                console.error("Failed to parse program proposal JSON:", e);
                textPart += `\n\n[Error: Format program dari AI tidak valid]`;
            }
        }

        return (
            <div className="space-y-3">
                {textPart && <div className="text-sm">{renderMiniMarkdown(textPart)}</div>}
                {jsonPart && (
                    <div className="bg-slate-800/50 backdrop-blur-md border border-blue-500/30 rounded-xl p-4 space-y-3 mt-2 shadow-lg shadow-blue-500/10">
                        <div className="flex items-center gap-2 text-blue-400">
                            <Dumbbell size={18} />
                            <h4 className="font-bold text-sm">{jsonPart.action === 'update' ? 'Update Program' : 'Usulan Program'}</h4>
                        </div>
                        <div>
                            <p className="font-bold text-white text-base">{cleanPlanName(jsonPart.planName)}</p>
                            <p className="text-xs text-slate-400 mt-1">{jsonPart.description}</p>
                        </div>
                        <div className="space-y-1">
                            {jsonPart.routines?.map((r, i) => {
                                const routineKey = `${msgIdx}-${i}`;
                                const isOpen = expandedRoutines.has(routineKey);
                                const daysArr = Array.isArray(r.assignedDays) ? r.assignedDays : (typeof r.assignedDays === 'string' ? [r.assignedDays] : []);
                                const daysLabel = daysArr.length ? daysArr.join(', ').toUpperCase() : null;
                                return (
                                    <div key={i} className="bg-slate-900 rounded-lg overflow-hidden">
                                        <button
                                            onClick={() => setExpandedRoutines(prev => {
                                                const next = new Set(prev);
                                                if (next.has(routineKey)) next.delete(routineKey); else next.add(routineKey);
                                                return next;
                                            })}
                                            className="w-full text-xs text-slate-300 flex justify-between items-start gap-2 p-2 text-left"
                                        >
                                            <span className="font-semibold text-blue-300">
                                                {daysLabel ? `${daysLabel}: ` : ''}{cleanRoutineName(r.name)}
                                            </span>
                                            <ChevronDown size={12} className={`shrink-0 mt-0.5 text-slate-400 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
                                        </button>
                                        {isOpen && (
                                            <div className="px-2 pb-2 space-y-1 animate-in fade-in duration-150">
                                                {(r.exercises || []).map((ex, j) => (
                                                    <div key={j} className="text-xs text-slate-400 flex justify-between items-center bg-black/20 px-2 py-1.5 rounded-md">
                                                        <span className="text-slate-200">{ex.name}</span>
                                                        <span className="font-sans font-bold tabular-nums shrink-0 ml-2">{ex.sets} × {ex.reps}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                        <button
                            disabled={Boolean(msg.accepted)}
                            onClick={async () => {
                                if (msg.accepted) return;
                                const ok = await Promise.resolve(onAcceptProgram(jsonPart));
                                if (ok !== false) {
                                    setMessages(prev => prev.map((m, idx) => idx === msgIdx ? { ...m, accepted: true } : m));
                                    setSessions(prev => prev.map(s => s.id === activeSessionId
                                        ? {
                                            ...s,
                                            messages: (s.messages || []).map((m, idx) => idx === msgIdx ? { ...m, accepted: true } : m),
                                            updatedAt: Date.now(),
                                        }
                                        : s));
                                    onClose();
                                }
                            }}
                            className={`w-full mt-2 font-bold py-2 rounded-xl text-sm transition-colors flex items-center justify-center gap-2 ${msg.accepted ? 'bg-emerald-600/80 text-white cursor-default opacity-80' : 'bg-blue-500 hover:bg-blue-600 text-white'}`}
                        >
                            <Check size={16} /> {msg.accepted ? 'Tersimpan' : 'Simpan'}
                        </button>
                    </div>
                )}
            </div>
        );
    };

    if (phase === 'closed') return null;

    // transform-origin = posisi tengah avatar, supaya scale expand/collapse dari sana
    const ox = avatarOrigin?.x ?? window.innerWidth / 2;
    const oy = avatarOrigin?.y ?? window.innerHeight;

    const isAnimatingIn  = phase === 'open';
    const isAnimatingOut = phase === 'closing';

    // Scale: 0 saat opening/closing, 1 saat open
    const scaleVal = isAnimatingIn ? 'scale(1)' : 'scale(0)';

    return (
        <>
        {/* Backdrop terpisah — hanya fade, tidak di-scale supaya tidak ganggu transform */}
        <div
            className="fixed inset-0 z-[99] bg-black/70 backdrop-blur-sm overscroll-contain touch-none"
            style={{
                opacity: isAnimatingIn ? 1 : 0,
                transition: isAnimatingIn
                    ? 'opacity 0.3s ease'
                    : 'opacity 0.28s ease',
                pointerEvents: isAnimatingIn ? 'auto' : 'none',
            }}
            onClick={onClose}
        />

        {/* Panel chat — di-scale dari titik avatar */}
        <div
            className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6 pointer-events-none overscroll-contain"
            style={{
                transformOrigin: `${ox}px ${oy}px`,
                transform: isAnimatingIn ? 'scale(1)' : 'scale(0.05)',
                opacity: isAnimatingIn ? 1 : 0,
                transition: isAnimatingOut
                    ? 'transform 0.32s cubic-bezier(0.32, 1, 0.23, 1), opacity 0.26s ease'
                    : 'transform 0.38s cubic-bezier(0.34, 1.15, 0.64, 1), opacity 0.3s ease',
            }}
        >
            <div className={`pointer-events-auto flex flex-col w-full max-w-md h-[85vh] max-h-[800px] ${theme === 'light' ? 'bg-white/95 border border-black/10 text-slate-900' : 'bg-slate-900/90 border border-white/10 text-white'} backdrop-blur-2xl rounded-[2rem] shadow-[0_0_40px_rgba(0,0,0,0.5)] overflow-hidden relative overscroll-contain`}>
            {isSidebarOpen && <div className="absolute inset-0 bg-black/60 z-[110] transition-opacity cursor-pointer" onClick={() => setIsSidebarOpen(false)} />}

            <div className={`absolute inset-y-0 left-0 w-64 ${t?.bgCardSolid || 'bg-slate-900'} border-r ${t?.border || 'border-white/10'} z-[120] transform transition-transform duration-300 flex flex-col ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
                <div className={`p-4 border-b ${t?.border || 'border-white/10'}`}>
                    <button onClick={handleNewChat} className={`w-full min-h-[42px] bg-blue-500/15 hover:bg-blue-500/25 ${t?.textAccent || 'text-blue-400'} border border-blue-500/30 font-bold py-2 px-4 rounded-xl flex items-center justify-center gap-2 transition-colors`}>
                        <Plus size={18} /> Chat Baru
                    </button>
                </div>
                <div className="flex-1 overflow-y-auto p-2 space-y-1 overscroll-contain touch-pan-y">
                    {[...sessions].sort((a, b) => b.updatedAt - a.updatedAt).map(session => (
                        <div
                            key={session.id}
                            onClick={() => {
                                setActiveSessionId(session.id);
                                setMessages(session.messages);
                                setIsSidebarOpen(false);
                                if (session.unread) setSessions(prev => prev.map(s => s.id === session.id ? { ...s, unread: false } : s));
                            }}
                            className={`w-full text-left p-3 rounded-xl flex items-center justify-between group cursor-pointer transition-colors ${activeSessionId === session.id ? `${t?.btnBg || 'bg-white/10'} ${t?.textMain || 'text-white'}` : session.origin === 'logy' ? `bg-blue-500/10 hover:bg-blue-500/15 ${t?.textMain || 'text-blue-100'}` : `hover:bg-black/5 dark:hover:bg-white/5 ${t?.textMuted || 'text-slate-400'}`}`}
                        >
                            <div className="flex items-center gap-2 truncate pr-2">
                                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${session.origin === 'logy' ? 'bg-blue-400' : 'bg-slate-600'}`} />
                                <span className="truncate text-sm font-medium">{session.title}</span>
                                {session.unread && <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />}
                            </div>
                            <button onClick={(e) => { e.stopPropagation(); handleDeleteChat(e, session.id); }} className="text-slate-500 hover:text-red-400 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shrink-0" title="Hapus">
                                <Trash2 size={16} />
                            </button>
                        </div>
                    ))}
                </div>
            </div>

            <div className="flex-1 flex flex-col w-full h-full relative">

                {/* Lapisan warna di belakang chat — kasih backdrop-blur bubble sesuatu buat
                    di-blur, tanpa ini efek glassmorphism-nya gak kerasa (blur cuma nge-blur
                    warna gelap rata, jadi kelihatan solid biasa). */}
                <div className="absolute inset-0 pointer-events-none overflow-hidden">
                    <div className="absolute -top-16 -left-12 w-64 h-64 rounded-full bg-blue-500/25 blur-3xl" />
                    <div className="absolute top-1/3 -right-16 w-72 h-72 rounded-full bg-indigo-500/20 blur-3xl" />
                    <div className="absolute bottom-0 left-1/4 w-56 h-56 rounded-full bg-sky-400/15 blur-3xl" />
                </div>

                {/* HEADER */}
                <div className={`p-4 border-b ${t?.border || 'border-white/10'} flex items-center justify-between ${theme === 'light' ? 'bg-white/70' : 'bg-black/40'} backdrop-blur-md z-10`}>
                    <div className="flex items-center gap-3">
                        <div
                            className="w-10 h-10 rounded-full border-2 border-blue-400 shadow-md bg-slate-900 shrink-0"
                            style={{ backgroundImage: 'url(/bg-program.webp)', backgroundSize: '450%', backgroundPosition: '52% 7%' }}
                        />
                        <div>
                            <h3 className={`font-bold ${t?.textMain || 'text-white'} leading-tight`}>Coach Logy</h3>
                            <div className="flex items-center gap-1 mt-1">
                                <span className={`w-2 h-2 rounded-full bg-emerald-500`}></span>
                                <span className={`${t?.textAccent || 'text-sky-400'} text-xs font-semibold`}>Online</span>
                            </div>
                        </div>
                    </div>
                    <button data-close-modal="true" onClick={onClose} aria-label="Tutup" className={`min-w-[42px] min-h-[42px] inline-flex items-center justify-center ${t?.textMuted || 'text-slate-400'} rounded-full ${t?.btnBg || 'bg-white/5'} transition-colors`}>
                        <X size={20} />
                    </button>
                </div>

                {/* CHAT AREA */}
                <div ref={chatScrollRef} className="flex-1 overflow-y-auto p-4 space-y-4 z-10 overscroll-contain touch-pan-y">
                    {messages.length === 0 && (
                        <div className="flex flex-col items-center justify-center text-center space-y-4 mt-8 mb-4">
                            <div 
                                className="w-16 h-16 rounded-full border-2 border-blue-500 shadow-lg bg-slate-900 shrink-0"
                                style={{ backgroundImage: 'url(/bg-program.webp)', backgroundSize: '450%', backgroundPosition: '52% 7%' }}
                            />
                            <div>
                                <p className={`${t?.textMain || 'text-white'} font-bold`}>Tanya Coach Logy</p>
                                <p className={`text-xs ${t?.textMuted || 'text-slate-400'} max-w-[280px] mx-auto mt-1`}>Saya bisa menganalisa riwayat latihanmu dan membuat program khusus.</p>
                                <p className={`text-xs ${t?.textMuted || 'text-slate-500'} mt-3 font-medium`}>Atau pilih FAQ instan berikut:</p>
                            </div>
                            <div className="w-full space-y-2 mt-4">
                                {(lang?.faqItems || FAQ_ITEMS).map((faq, i) => (
                                    <button 
                                        key={i}
                                        onClick={() => handleFaqClick(faq)}
                                        className={`w-full text-left ${t?.btnBg || 'bg-white/5'} border ${t?.border || 'border-white/10'} ${t?.textMain || 'text-slate-300'} text-sm p-3 rounded-xl transition-colors group flex items-center justify-between`}
                                    >
                                        <span className="flex-1 pr-2">{faq.q}</span>
                                        <ChevronRight size={16} className="text-slate-600 group-hover:text-blue-400 transition-colors shrink-0" />
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                    
                    {messages.map((msg, idx) => {
                        const isThinkingPlaceholder = msg.role !== 'user' && msg.content === '' && isLoading && idx === messages.length - 1;
                        return (
                        <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} gap-2 items-end mb-2`}>
                            {msg.role !== 'user' && (
                                <div
                                    className="w-8 h-8 rounded-full border border-white/20 shadow-md shrink-0 mb-1"
                                    style={{ backgroundImage: 'url(/bg-program.webp)', backgroundSize: '450%', backgroundPosition: '52% 7%' }}
                                />
                            )}
                            {msg.role === 'user' && setLogyMemory && (
                                <button
                                    onClick={() => handleSaveMemory(msg.content)}
                                    title="Simpan sebagai memori"
                                    className={`p-1.5 rounded-full transition-colors mb-1 shrink-0 ${(logyMemory || []).includes(msg.content.trim().slice(0, 160)) ? 'text-blue-400' : 'text-slate-600 hover:text-blue-400'}`}
                                >
                                    <Bookmark size={14} fill={(logyMemory || []).includes(msg.content.trim().slice(0, 160)) ? 'currentColor' : 'none'} />
                                </button>
                            )}
                            <div className={`max-w-[85%] rounded-2xl p-4 ${msg.role === 'user' ? (theme === 'light' ? 'bg-blue-600 text-white shadow-md rounded-tr-sm' : 'bg-gradient-to-b from-blue-500/30 to-blue-600/15 backdrop-blur-xl saturate-150 border border-blue-400/30 shadow-lg text-white rounded-tr-sm') : (theme === 'light' ? 'bg-slate-100 text-slate-900 border border-black/10 rounded-tl-sm shadow-sm' : 'bg-gradient-to-b from-white/15 to-white/5 backdrop-blur-xl saturate-150 text-slate-100 border border-white/15 rounded-tl-sm shadow-lg shadow-black/20')}`}>
                                {isThinkingPlaceholder ? (
                                    <div className="flex items-center gap-2">
                                        <Loader2 size={16} className="text-blue-400 animate-spin shrink-0" />
                                        <span className={`text-xs ${theme === 'light' ? 'text-blue-700' : 'text-blue-300'}`}>{THINKING_PHASES[thinkingPhaseIdx]}</span>
                                    </div>
                                ) : (
                                    <>
                                        {renderMessageContent(msg, idx)}
                                        <div className={`text-xs mt-2 opacity-50 ${msg.role === 'user' ? 'text-right' : 'text-left'}`}>
                                            {new Date(msg.timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>
                        );
                    })}
                    <div ref={messagesEndRef} />
                </div>

                {/* INPUT AREA */}
                <div className={`p-4 pb-8 sm:pb-4 border-t ${t?.border || 'border-white/10'} ${theme === 'light' ? 'bg-white/80' : 'bg-black/40'} backdrop-blur-md z-10`}>
                    <div className="flex items-center gap-2">
                        <button 
                            onClick={() => setIsSidebarOpen(true)} 
                            className={`p-3 ${t?.textMuted || 'text-slate-400'} ${t?.btnBg || 'bg-white/5'} border ${t?.border || 'border-white/10'} rounded-xl transition-colors shrink-0`}
                            title="Menu Sesi Chat"
                        >
                            <Menu size={20} />
                        </button>
                        <textarea
                            ref={inputRef}
                            value={input}
                            onChange={(e) => { setInput(e.target.value); autoResizeInput(); }}
                            onKeyDown={handleInputKeyDown}
                            placeholder="Tanya Logy"
                            className={`flex-1 ${theme === 'light' ? 'bg-black/5 text-slate-900 border-black/10' : 'bg-white/[0.04] text-white border-white/5'} backdrop-blur-sm text-sm rounded-xl px-4 py-3 outline-none border focus:border-blue-500/50 resize-none max-h-32`}
                            rows={1}
                            style={{ minHeight: '44px' }}
                        />
                        {isLoading ? (
                            <button
                                onClick={() => abortControllerRef.current?.abort()}
                                aria-label="Hentikan"
                                title="Hentikan"
                                className="p-3 bg-rose-500/80 hover:bg-rose-600 backdrop-blur-md border border-rose-400/30 text-white rounded-xl transition-colors shrink-0 flex items-center justify-center"
                            >
                                <Square size={20} fill="currentColor" />
                            </button>
                        ) : (
                            <button 
                                onClick={handleSend}
                                disabled={!input.trim()}
                                className="p-3 bg-blue-500/80 hover:bg-blue-600 backdrop-blur-md border border-blue-400/30 disabled:opacity-50 disabled:hover:bg-blue-500 text-white rounded-xl transition-colors shrink-0 flex items-center justify-center"
                            >
                                <Send size={20} />
                            </button>
                        )}
                    </div>
                </div>

            </div>
            </div> {/* inner rounded box */}
        </div>
        </>
    );
}
