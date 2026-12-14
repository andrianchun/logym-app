# LOGYM — Schema Contract (`SCHEMA.md`)

Kontrak resmi koleksi Firestore pada project **`hexa-life`** (dideklarasikan di [`E:\CODING\hexa-life\firestore.rules`](file:///e:/CODING/hexa-life/firestore.rules)).

## Koleksi Utama & Profil
- `hexa_profiles/{uid}` & `hexa_usernames/{username}` — Identitas & preferensi lintas-aplikasi (`prefs: { theme, themeUpdatedAt, lang, langUpdatedAt }`)
- `logym_users/{uid}` — Profil latihan, `programs`, `exerciseLibrary`, `settings`, `username` (permanen), flag ban
  - `/history_years/{year}` — Riwayat latihan dikelompokkan per tahun (`fieldOverrides` no-index di `history_years/*`)
  - `/history_backups/{backupId}` — Cadangan harian otomatis
  - `/active_sessions/{deviceId}` — Sesi latihan berjalan per perangkat
  - `/ai_sessions/{sessionId}` — Riwayat chat AI Coach Logy
- `logym_admins/{uid}` — Penanda admin (hanya dicek via `exists()` di rules)

## Koleksi Komunitas & Analitik
- `logym_community_users/{uid}` — Profil publik komunitas (`followerCount`, `followingCount`)
- `logym_community_posts/{postId}` & `/comments/{commentId}` — Unggahan komunitas, likes, laporan
- `logym_usernames/{username}`, `logym_notifications/{notifId}`, `logym_follows/{followId}`, `logym_blocks/{blockId}`
- `logym_leaderboards/{weekId}`, `logym_community_reports/{reportId}`, `logym_exercise_stats/{slug}`
- `logym_ai_inbox/{id}`, `logym_bug_reports/{id}`
- `logym__aiUsage/{uid}` — Penghitung batas pemanggilan AI harian (ditulis oleh Cloud Functions)
