import { db } from '../firebase';
import {
  collection, addDoc, getDocs, getDoc, query, orderBy, limit,
  serverTimestamp, doc, setDoc, updateDoc, deleteDoc,
  increment, where, writeBatch, arrayUnion, arrayRemove
} from 'firebase/firestore';
import { cleanFirestoreData } from './historySync';

// ─── Community User Registration ────────────────────────────────────────────
export const registerToCommunity = async (userId, userProfile) => {
  if (!userId) return;
  try {
    const userRef = doc(db, 'logym_community_users', userId);
    await setDoc(userRef, cleanFirestoreData({
      name: userProfile.name || 'Lyfit User',
      photoUrl: userProfile.photoUrl || '',
      totalWorkouts: userProfile.totalWorkouts || 0,
      totalVolume: userProfile.totalVolume || 0,
      badges: userProfile.badges || [],
      lastActive: serverTimestamp()
    }), { merge: true });
  } catch (err) {
    console.error("Gagal update profil komunitas:", err);
  }
};

// ─── Leaderboard Engine (Weekly Atomic Increments) ─────────────────────────
export const getCurrentWeekId = () => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}_W${weekNo}`;
};

export const updateLeaderboardScore = async (userId, userName, userPhoto, scoreChange) => {
  if (!userId) return;
  try {
    const weekId = getCurrentWeekId();
    const lbRef = doc(db, 'logym_leaderboards', weekId);
    // PENTING: setDoc (walau dengan merge) TIDAK menafsirkan titik sebagai nested path —
    // key "scores.uid.score" akan jadi nama field literal. Gunakan objek nested agar
    // merge:true melakukan deep-merge dan getWeeklyLeaderboard bisa membaca data.scores.
    await setDoc(lbRef, cleanFirestoreData({
      scores: {
        [userId]: {
          score: increment(scoreChange),
          name: userName || 'Pengguna',
          photoUrl: userPhoto || null,
        }
      }
    }), { merge: true });
  } catch(e) { console.error("Update LB Error:", e); }
};

export const getWeeklyLeaderboard = async () => {
  try {
    const weekId = getCurrentWeekId();
    const lbRef = doc(db, 'logym_leaderboards', weekId);
    const snap = await getDoc(lbRef);
    const data = snap.exists() ? snap.data() : null;
    const scores = data?.scores || {};

    const arr = Object.entries(scores).map(([id, val]) => ({
      id,
      name: val.name,
      photoUrl: val.photoUrl,
      score: val.score || 0
    }));
    arr.sort((a, b) => b.score - a.score);
    let top = arr.slice(0, 10);

    // scores.{weekId} cuma berisi user yang sudah aktif (atau seed 0 dari diri sendiri)
    // minggu ini — kalau komunitasnya masih kecil, leaderboard bisa kelihatan kosong
    // walau total user yang ada sebenarnya < 10. Isi sisa slot dengan user komunitas lain
    // (skor 0, cuma buat tampilan — TIDAK ditulis ke Firestore, jadi aman dari rules yang
    // cuma izinin user nulis skor miliknya sendiri).
    if (top.length < 10) {
      const existingIds = new Set(top.map(u => u.id));
      const usersSnap = await getDocs(query(collection(db, 'logym_community_users'), limit(10 + top.length + 5)));
      const padding = [];
      usersSnap.forEach(docSnap => {
        if (padding.length >= 10 - top.length) return;
        if (existingIds.has(docSnap.id)) return;
        const u = docSnap.data();
        padding.push({ id: docSnap.id, name: u.name || 'Pengguna', photoUrl: u.photoUrl || null, score: 0 });
      });
      top = [...top, ...padding];
    }

    return top;
  } catch(e) {
    console.error("Fetch LB Error:", e);
    return [];
  }
};

// ─── Share Workout to Feed ────────────────────────────────────────────────────
export const shareWorkoutToFeed = async (userId, userName, userPhoto, workoutData) => {
  try {
    await addDoc(collection(db, 'logym_community_posts'), cleanFirestoreData({
      sourceApp: 'logym',
      userId,
      userName: userName || 'Anonim',
      userPhoto: userPhoto || null,
      type: 'workout_log',
      workoutName: workoutData.programName || 'Sesi Latihan',
      duration: workoutData.duration || '00:00',
      totalVolume: workoutData.totalVolume || 0,
      imageUrl: workoutData.imageUrl || null,
      timestamp: serverTimestamp(),
      likes: 0,
      likedBy: [],
      commentCount: 0,
    }));
    // Sesi latihan beneran dihargai lebih tinggi dari sekadar posting/share (lihat
    // updateLeaderboardScore call lain: createCommunityPost/shareAchievementToFeed/repostPost = +1)
    await updateLeaderboardScore(userId, userName, userPhoto, 3);
  } catch (err) {
    console.error("Gagal share ke feed:", err);
  }
};

// ─── Create Community Post ────────────────────────────────────────────────────
export const createCommunityPost = async (userId, userName, userPhoto, postData) => {
  try {
    const docRef = await addDoc(collection(db, 'logym_community_posts'), cleanFirestoreData({
      sourceApp: 'logym',
      userId,
      userName: userName || 'Anonim',
      userPhoto: userPhoto || null,
      type: postData.type || 'user_post',
      text: postData.text || '',
      imageUrls: postData.imageUrls || [],
      programName: postData.programName || (postData.programData?.name) || null,
      duration: postData.duration || null,
      totalVolume: postData.totalVolume || null,
      exercises: postData.programData?.exercises || null,
      routines: postData.programData?.routines || null,
      planName: postData.programData?.planName || null,
      restTime: postData.programData?.restTime || null,
      programData: postData.programData || null,
      originalPostId: postData.originalPostId || null,
      originalUserId: postData.originalUserId || null,
      originalUserName: postData.originalUserName || 'Anonim',
      originalUserPhoto: postData.originalUserPhoto || null,
      originalText: postData.originalText || '',
      originalImageUrls: postData.originalImageUrls || [],
      originalType: postData.originalType || null,
      timestamp: serverTimestamp(),
      likes: 0,
      likedBy: [],
      commentCount: 0,
    }));
    if (postData.type === 'repost' && postData.originalUserId && postData.originalUserId !== userId) {
      await sendNotification(postData.originalUserId, { type: 'repost', fromUserId: userId, fromUserName: userName, fromUserPhoto: userPhoto, postId: postData.originalPostId });
    }
    // Post/share biasa tetap dihargai, tapi lebih kecil dari sesi latihan beneran (shareWorkoutToFeed = +3)
    await updateLeaderboardScore(userId, userName, userPhoto, 1);
    return docRef.id;
  } catch (err) {
    console.error("Gagal membuat postingan:", err);
    throw err;
  }
};

// ─── Update Post ──────────────────────────────────────────────────────────────
export const updatePost = async (postId, updateData) => {
  try {
    const ref = doc(db, 'logym_community_posts', postId);
    const safeData = cleanFirestoreData({
      ...updateData,
      editedAt: serverTimestamp()
    });
    await updateDoc(ref, safeData);
  } catch (err) {
    console.error("Gagal update post:", err);
    throw err;
  }
};

// ─── Delete Post ──────────────────────────────────────────────────────────────
export const deletePost = async (postId) => {
  try {
    await deleteDoc(doc(db, 'logym_community_posts', postId));
  } catch (err) {
    console.error("Gagal hapus post:", err);
    throw err;
  }
};

// ─── Toggle Like ──────────────────────────────────────────────────────────────
export const toggleLike = async (postId, userId, postOwnerId, fromUserName = null, fromUserPhoto = null) => {
  const postRef = doc(db, 'logym_community_posts', postId);
  const snap = await getDoc(postRef);
  if (!snap.exists()) return;
  const liked = (snap.data().likedBy || []).includes(userId);

  if (liked) {
    await updateDoc(postRef, { likes: increment(-1), likedBy: arrayRemove(userId) });
  } else {
    await updateDoc(postRef, { likes: increment(1), likedBy: arrayUnion(userId) });
    if (postOwnerId && postOwnerId !== userId) {
      await sendNotification(postOwnerId, { type: 'like', fromUserId: userId, fromUserName, fromUserPhoto, postId });
    }
  }
  return !liked;
};

// --- Repost -------------------------------------------------------------------
export const repostPost = async (userId, userName, userPhoto, originalPost, caption = '') => {
  try {
    const docRef = await addDoc(collection(db, 'logym_community_posts'), cleanFirestoreData({
      sourceApp: 'logym',
      userId,
      userName: userName || 'Anonim',
      userPhoto: userPhoto || null,
      type: 'repost',
      originalPostId: originalPost.id,
      originalUserId: originalPost.userId || null,
      originalUserName: originalPost.userName || 'Anonim',
      originalUserPhoto: originalPost.userPhoto || null,
      originalText: originalPost.text || '',
      originalImageUrls: originalPost.imageUrls || [],
      originalType: originalPost.type || null,
      text: caption,
      timestamp: serverTimestamp(),
      likes: 0,
      likedBy: [],
      commentCount: 0,
    }));
    if (originalPost.userId !== userId) {
      await sendNotification(originalPost.userId, { type: 'repost', fromUserId: userId, fromUserName: userName, fromUserPhoto: userPhoto, postId: originalPost.id });
    }
    await updateLeaderboardScore(userId, userName, userPhoto, 1);
    return docRef.id;
  } catch (err) {
    console.error("Gagal repost:", err);
    throw err;
  }
};

// --- Comments -----------------------------------------------------------------
export const addComment = async (postId, { userId, userName, userPhoto, text }, postOwnerId) => {
  try {
    const ref = collection(db, 'logym_community_posts', postId, 'comments');
    await addDoc(ref, cleanFirestoreData({ userId, userName: userName || 'Anonim', userPhoto: userPhoto || null, text, timestamp: serverTimestamp() }));
    await updateDoc(doc(db, 'logym_community_posts', postId), { commentCount: increment(1) });
    if (postOwnerId && postOwnerId !== userId) {
      await sendNotification(postOwnerId, { type: 'comment', fromUserId: userId, fromUserName: userName, fromUserPhoto: userPhoto, postId });
    }
  } catch (err) {
    console.error("Gagal tambah komentar:", err);
    throw err;
  }
};

export const getComments = async (postId) => {
  try {
    const q = query(collection(db, 'logym_community_posts', postId, 'comments'), orderBy('timestamp', 'asc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (err) {
    console.error("Gagal fetch komentar:", err);
    return [];
  }
};

// ─── Feed ─────────────────────────────────────────────────────────────────────
export const getGlobalFeed = async (limitCount = 30) => {
  try {
    const q = query(collection(db, 'logym_community_posts'), orderBy('timestamp', 'desc'), limit(limitCount));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (err) {
    console.error("Gagal fetch feed:", err);
    return [];
  }
};

export const getFollowingFeed = async (followingIds = [], limitCount = 30) => {
  if (!followingIds || followingIds.length === 0) return [];
  try {
    // Firestore 'in' operator supports up to 30 items.
    const chunks = [];
    for (let i = 0; i < followingIds.length; i += 30) {
      chunks.push(followingIds.slice(i, i + 30));
    }
    
    let allPosts = [];
    for (const chunk of chunks) {
      try {
        const q = query(collection(db, 'logym_community_posts'), where('userId', 'in', chunk), orderBy('timestamp', 'desc'), limit(limitCount));
        const snap = await getDocs(q);
        allPosts = [...allPosts, ...snap.docs.map(d => ({ id: d.id, ...d.data() }))];
      } catch (err) {
        // Fallback jika belum ada index composite (userId IN, timestamp DESC)
        console.warn("Fallback getFollowingFeed (unindexed):", err);
        const q = query(collection(db, 'logym_community_posts'), where('userId', 'in', chunk), limit(100));
        const snap = await getDocs(q);
        allPosts = [...allPosts, ...snap.docs.map(d => ({ id: d.id, ...d.data() }))];
      }
    }
    
    return allPosts
      .sort((a, b) => (b.timestamp?.toMillis?.() ?? 0) - (a.timestamp?.toMillis?.() ?? 0))
      .slice(0, limitCount);
  } catch (err) {
    console.error("Gagal fetch following feed:", err);
    return [];
  }
};

export const getUserPosts = async (userId, limitCount = 30) => {
  try {
    // Query ideal — butuh composite index (userId ASC, timestamp DESC), lihat firestore.indexes.json
    const q = query(collection(db, 'logym_community_posts'), where('userId', '==', userId), orderBy('timestamp', 'desc'), limit(limitCount));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (err) {
    // Fallback saat index belum di-deploy: tanpa orderBy hasilnya berdasarkan urutan ID,
    // jadi ambil lebih banyak lalu sort di client agar 30 teratas benar-benar terbaru.
    try {
      const q = query(collection(db, 'logym_community_posts'), where('userId', '==', userId), limit(200));
      const snap = await getDocs(q);
      return snap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.timestamp?.toMillis?.() ?? 0) - (a.timestamp?.toMillis?.() ?? 0))
        .slice(0, limitCount);
    } catch (err2) {
      console.error("Gagal fetch user posts:", err2);
      return [];
    }
  }
};

// ─── Notifications ────────────────────────────────────────────────────────────
export const sendNotification = async (toUserId, { type, fromUserId, fromUserName = null, fromUserPhoto = null, postId = null }) => {
  if (!toUserId || !fromUserId) return;
  try {
    await addDoc(collection(db, 'logym_notifications'), cleanFirestoreData({
      toUserId, type, fromUserId, fromUserName, fromUserPhoto, postId, read: false, createdAt: serverTimestamp()
    }));
  } catch (err) {
    console.error("Gagal kirim notifikasi:", err);
  }
};

export const getNotifications = async (userId, limitCount = 30) => {
  try {
    // Query ideal — butuh composite index (toUserId ASC, createdAt DESC), lihat firestore.indexes.json
    const q = query(collection(db, 'logym_notifications'), where('toUserId', '==', userId), orderBy('createdAt', 'desc'), limit(limitCount));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (err) {
    // Fallback saat index belum di-deploy: ambil lebih banyak lalu sort di client
    try {
      const q = query(collection(db, 'logym_notifications'), where('toUserId', '==', userId), limit(200));
      const snap = await getDocs(q);
      return snap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0))
        .slice(0, limitCount);
    } catch (err2) {
      console.error("Gagal fetch notifikasi:", err2);
      return [];
    }
  }
};

export const markNotificationsRead = async (userId) => {
  try {
    const q = query(collection(db, 'logym_notifications'), where('toUserId', '==', userId), where('read', '==', false), limit(200));
    const snap = await getDocs(q);
    const batch = writeBatch(db);
    snap.docs.forEach(d => batch.update(d.ref, { read: true }));
    await batch.commit();
  } catch (err) {
    console.error("Gagal mark notifikasi:", err);
  }
};

// ─── Leaderboard ─────────────────────────────────────────────────────────────
export const getLeaderboard = async (limitCount = 50) => {
  try {
    const q = query(collection(db, 'logym_community_users'), orderBy('totalWorkouts', 'desc'), limit(limitCount));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (err) {
    console.error("Gagal fetch leaderboard:", err);
    return [];
  }
};

export const shareTemplate = async (userId, userName, program) => {
  try {
    const docRef = await addDoc(collection(db, 'logym_community_posts'), cleanFirestoreData({
      sourceApp: 'logym',
      type: 'template', userId, userName: userName || 'Coach Logy',
      programName: program.name || 'My Custom Program',
      planName: program.planName || 'Custom Plan',
      exercises: program.exercises || [],
      restTime: program.restTime || 90,
      downloads: 0, likes: 0, likedBy: [], commentCount: 0,
      timestamp: serverTimestamp()
    }));
    return docRef.id;
  } catch (err) {
    console.error("Gagal share template:", err);
    throw err;
  }
};

const inFlightAchievementShares = new Set();
const recentAchievementShares = new Map();

export const shareAchievementToFeed = async (userId, userName, userPhoto, achievement) => {
  if (!userId || !achievement?.id) return null;
  const dedupKey = `${userId}_${achievement.id}`;

  // 1. Cegah request paralel (double tap / multi click beruntun)
  if (inFlightAchievementShares.has(dedupKey)) {
    console.warn("Share achievement sudah berjalan, abaikan klik ganda:", dedupKey);
    return null;
  }

  // 2. Debounce cooldown 15 detik agar tidak terjadi spam postingan identik
  const lastShared = recentAchievementShares.get(dedupKey);
  if (lastShared && (Date.now() - lastShared) < 15000) {
    console.warn("Pencapaian ini baru saja dibagikan, klik spam dicegah:", dedupKey);
    return null;
  }

  inFlightAchievementShares.add(dedupKey);
  recentAchievementShares.set(dedupKey, Date.now());

  try {
    const docRef = await addDoc(collection(db, 'logym_community_posts'), cleanFirestoreData({
      sourceApp: 'logym',
      type: 'achievement', userId, userName: userName || 'Anonim',
      userPhoto: userPhoto || null,
      achievementId: achievement.id, achievementTitle: achievement.title,
      likes: 0, likedBy: [], commentCount: 0,
      timestamp: serverTimestamp()
    }));
    await updateLeaderboardScore(userId, userName, userPhoto, 1);
    return docRef.id;
  } catch (err) {
    console.error("Gagal share achievement:", err);
    return null;
  } finally {
    inFlightAchievementShares.delete(dedupKey);
  }
};

export const getSharedTemplates = async (limitCount = 20) => {
  try {
    const q = query(collection(db, 'logym_community_posts'), orderBy('timestamp', 'desc'), limit(limitCount));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (err) {
    console.error("Gagal fetch templates:", err);
    return [];
  }
};


// ─── Update User Profile in Feed ──────────────────────────────────────────────

// ─── Update User Profile in Feed ──────────────────────────────────────────────
export const updateUserProfileInFeed = async (userId, newName, newPhoto, newUsername, newGender, newAge) => {
  if (!userId) return;
  try {
    // 1. Update community_users (Use set with merge because document might not exist)
    const userRef = doc(db, 'logym_community_users', userId);
    const userUpdate = {};
    if (newName !== undefined) userUpdate.name = newName;
    if (newPhoto !== undefined) userUpdate.photoUrl = newPhoto;
    if (newUsername !== undefined) userUpdate.username = newUsername;
    // Hanya gender + usia (angka hasil hitung) yang dipublikasikan — tanggal lahir asli
    // tetap privat di users/{uid} dan sengaja tidak pernah disalin ke sini.
    if (newGender !== undefined) userUpdate.gender = newGender;
    if (newAge !== undefined) userUpdate.age = newAge;
    if (Object.keys(userUpdate).length > 0) {
      await setDoc(userRef, cleanFirestoreData(userUpdate), { merge: true });
    }

    // 1.5 Update leaderboard for the current week
    if (Object.keys(userUpdate).length > 0) {
      const weekId = getCurrentWeekId();
      const lbRef = doc(db, 'logym_leaderboards', weekId);
      const lbSnap = await getDoc(lbRef);
      if (lbSnap.exists()) {
        const lbData = lbSnap.data();
        if (lbData.scores && lbData.scores[userId]) {
           const lbUpdate = {};
           if (newName !== undefined) lbUpdate[`scores.${userId}.name`] = newName;
           if (newPhoto !== undefined) lbUpdate[`scores.${userId}.photoUrl`] = newPhoto;
           if (Object.keys(lbUpdate).length > 0) await updateDoc(lbRef, cleanFirestoreData(lbUpdate));
        }
      }
    }

    // 2. Update all posts in community_posts — WriteBatch maksimal 500 operasi, pecah per 450
    const postUpdate = {};
    if (newName !== undefined) postUpdate.userName = newName;
    if (newPhoto !== undefined) postUpdate.userPhoto = newPhoto;

    if (Object.keys(postUpdate).length > 0) {
      const postsQuery = query(collection(db, 'logym_community_posts'), where('userId', '==', userId), limit(450));
      const snap = await getDocs(postsQuery);
      for (let i = 0; i < snap.docs.length; i += 450) {
        const batch = writeBatch(db);
        snap.docs.slice(i, i + 450).forEach((d) => batch.update(d.ref, postUpdate));
        await batch.commit();
      }
    }
  } catch (err) {
    console.error('Gagal update user profile in feed:', err);
  }
};

export const searchUsers = async (searchQuery) => {
  if (!searchQuery) return [];
  const qStr = searchQuery.toLowerCase().replace(/^@/, '').trim();
  if (!qStr) return [];
  
  try {
    const usersRef = collection(db, 'logym_community_users');
    const resultsMap = new Map();

    // 1. Search by username (lowercase)
    const usernameQ = query(usersRef, where('username', '>=', qStr), where('username', '<=', qStr + '\uf8ff'), limit(10));
    const snap1 = await getDocs(usernameQ);
    snap1.forEach(doc => {
      const data = doc.data();
      resultsMap.set(doc.id, {
        id: doc.id,
        name: data.name || 'Pengguna',
        photoUrl: data.photoUrl || data.photoURL || null,
        username: data.username || null,
        totalWorkouts: data.totalWorkouts ?? 0,
        level: data.level ?? null,
      });
    });

    // 2. Search by name (Capitalized First Letter)
    const capitalizedQ = qStr.charAt(0).toUpperCase() + qStr.slice(1);
    const nameQ = query(usersRef, where('name', '>=', capitalizedQ), where('name', '<=', capitalizedQ + '\uf8ff'), limit(10));
    const snap2 = await getDocs(nameQ);
    snap2.forEach(doc => {
      if (!resultsMap.has(doc.id)) {
        const data = doc.data();
        resultsMap.set(doc.id, {
          id: doc.id,
          name: data.name || 'Pengguna',
          photoUrl: data.photoUrl || data.photoURL || null,
          username: data.username || null,
          totalWorkouts: data.totalWorkouts ?? 0,
          level: data.level ?? null,
        });
      }
    });

    return Array.from(resultsMap.values());
  } catch (err) {
    console.error("Gagal search user:", err);
    return [];
  }
};

export const getUserWeeklyScoreAndRank = async (userId) => {
  try {
    const weekId = getCurrentWeekId();
    const lbRef = doc(db, 'logym_leaderboards', weekId);
    const snap = await getDoc(lbRef);
    if (!snap.exists()) return { score: 0, rank: 0 };
    const scores = snap.data().scores || {};
    const myScore = scores[userId]?.score || 0;
    
    let rank = 1;
    for (const uid in scores) {
      if (scores[uid].score > myScore) rank++;
    }
    return { score: myScore, rank };
  } catch (err) {
    console.error("Gagal get user score:", err);
    return { score: 0, rank: 0 };
  }
};
