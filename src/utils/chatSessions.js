// Pemilihan sesi chat Coach Logy: dipakai GymAIChat agar chat kembali ke sesi terakhir yang dibuka.
export const lastChatSessionKey = (uid) => `lyfit_ai_last_session_${uid || 'guest'}`;

export function sortSessionsRecent(sessions) {
  return [...(sessions || [])].sort((a, b) => (b?.updatedAt || 0) - (a?.updatedAt || 0));
}

// Sesi terakhir dipakai (kalau masih ada) -> sesi paling baru -> null.
export function pickInitialSessionId(sessions, preferredId) {
  const list = sessions || [];
  if (preferredId && list.some((s) => s.id === preferredId)) return preferredId;
  return sortSessionsRecent(list)[0]?.id ?? null;
}

// Cache lokal: 3 sesi terbaru + sesi aktif (walau lebih lama) agar sesi terakhir selalu bisa dipulihkan instan.
export function pickSessionsForLocalCache(sessions, activeId, max = 3) {
  const recent = sortSessionsRecent(sessions).slice(0, max);
  if (activeId && !recent.some((s) => s.id === activeId)) {
    const active = (sessions || []).find((s) => s.id === activeId);
    if (active) recent.push(active);
  }
  return recent;
}
