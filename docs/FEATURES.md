# Katalog Fitur & Pipeline — LoGym (`logym.app`)

- **Stack & Backend:** React 18 + Vite + Tailwind + Capacitor + Firebase `hexa-life` (`logym_*`, hosting `logym`/`logymassets`, Functions `logymAiChat`, `logymAiVision`).
- **Catatan Hemat Token:** Dibaca *on-demand* hanya saat menjalankan `"fitur"` atau menyentuh pipeline terkait. Jaga tetap ringkas 1 baris per fitur.

## Modul Latihan & Kalkulasi SSOT
| Fitur | Pipeline (UI → Logic → Data/Sync) | File Kunci | Titik Rawan |
|---|---|---|---|
| Sesi Latihan & Immersive | `WorkoutTab` / `ImmersiveWorkout` / `FloatingTimer` → Catat set `${ex.id}-${workoutId}` → `history_years` & `active_sessions` | `src/pages/WorkoutTab.jsx`, `src/components/ImmersiveWorkout.jsx`, `src/components/FloatingTimer.jsx`, `src/components/WorkoutHeader.jsx`, `src/components/EmptyWorkoutState.jsx`, `src/components/UnifiedExerciseCard.jsx`, `src/utils/workoutTimerPlugin.js` | Desync 5-layer (Floating/Immersive/Tab/Kalender/Cloud) |
| Engine SSOT Tonase, 1RM & Tempo | Input beban/rep → `workoutCalc` + `tempoEngine` + `voicePT` + `wakeLock` → Tonase & estimasi 1RM | `src/utils/workoutCalc.js`, `src/utils/tempoEngine.js`, `src/utils/voicePT.js`, `src/utils/audio.js`, `src/hooks/useWakeLock.js` | `NaN` pada set bodyweight/durasi atau timer non-monotonik |
| Program Latihan & Kuesioner | `ProgramTab` / `ProgramSelector` / `ProgramQuestionnaireModal` → Pilih/generate template → `logym_users` | `src/pages/ProgramTab.jsx`, `src/components/ProgramCard.jsx`, `src/components/ProgramSelector.jsx`, `src/modals/ProgramQuestionnaireModal.jsx`, `src/data/programTemplates.js`, `src/utils/programNaming.js`, `src/components/GymManagerModal.jsx` | Duplikasi ID program atau ganti gym mereset pilihan |

## Modul Database Gerakan, 3D & Media Anti-IDM
| Fitur | Pipeline (UI → Logic → Data/Sync) | File Kunci | Titik Rawan |
|---|---|---|---|
| Database Gerakan & Alternatif | `DatabaseTab` + `AddExerciseModal` + `AlternativeExerciseModal` → Search & popularitas → `exerciseLibrary` | `src/pages/DatabaseTab.jsx`, `src/modals/AddExerciseModal.jsx`, `src/components/ExerciseDetailModal.jsx`, `src/components/AlternativeExerciseModal.jsx`, `src/modals/LibManagerModal.jsx`, `src/components/FilterChips.jsx`, `src/components/EquipmentIcon.jsx`, `src/utils/exerciseSearch.js`, `src/utils/exerciseDbApi.js`, `src/utils/exercisePopularity.js` | Alias/sinonim gerakan tidak ketemu atau duplikat slug |
| 3D Viewer, Video `.hxdat` & Highlight | `Exercise3DViewer` / `ProtectedLoopVideo` / `TwoFrameMotionLoop` → Decode off-DOM ke `<canvas>` → Highlight otot | `src/components/Exercise3DViewer.jsx`, `src/utils/exercise3dEngine.js`, `src/components/ProtectedLoopVideo.jsx`, `src/utils/protectedMedia.js`, `src/components/TwoFrameMotionLoop.jsx`, `src/components/GeneralVideosModal.jsx`, `src/components/react-body-highlighter/index.js` | Memory leak WebGL (`.dispose()`) atau fallback YouTube `postMessage` |
| AR Posture Checker | Kamera → Ekstrak pose → Skor postur real-time `postureScorer` → Umpan balik form | `src/components/ARPostureChecker.jsx`, `src/utils/postureScorer.js` | Kamera tidak dilepas saat keluar modal |

## Modul Dashboard, Progres, Kalender & Biometrik
| Fitur | Pipeline (UI → Logic → Data/Sync) | File Kunci | Titik Rawan |
|---|---|---|---|
| Dashboard, Readiness, BMR & Vitals | `DashboardTab` → Hitung `readinessEngine`, `bmr`, `hrZones`, `WellnessCheckModal` → Chart & ring | `src/pages/DashboardTab.jsx`, `src/components/DashboardChart.jsx`, `src/components/DashboardModals.jsx`, `src/components/ActivityRings.jsx`, `src/components/ActivityChart.jsx`, `src/components/IntradayEnergyChart.jsx`, `src/components/VitalsChart.jsx`, `src/components/WellnessCheckModal.jsx`, `src/utils/readinessEngine.js`, `src/utils/bmr.js`, `src/utils/hrZones.js`, `src/utils/numberFormat.js` | BMR/HR zone `NaN` bila usia/berat profil kosong |
| Progres Otot, Kalender & Pencapaian | `ProgressTab` + `CalendarTab` → Agregasi volume otot & streak → `MuscleProgress` & `AchievementPopup` | `src/pages/ProgressTab.jsx`, `src/components/MuscleProgress.jsx`, `src/pages/CalendarTab.jsx`, `src/components/AchievementPopup.jsx`, `src/components/UnifiedBadge.jsx`, `src/components/PanoramicSlider.jsx`, `src/data/achievements.jsx` | Tanggal workout lintas-hari atau pencapaian terpicu ulang |
| Health Connect & Timbangan BLE | `BleDeviceCard` + `useBleManager` / `healthConnect` → Parse timbangan Xiaomi & HC → Simpan bio harian | `src/components/BleDeviceCard.jsx`, `src/hooks/useBleManager.js`, `src/utils/ble.js`, `src/utils/xiaomiScaleCalc.js`, `src/utils/healthConnect.js`, `src/utils/hcSchedule.js` | Packet BLE terputus atau jadwal HC menumpuk |
| Cloud Sync & Kompresi 1 MiB | Selesai latihan / edit → `cleanFirestoreData`, `compactDayBioData`, `buildBioDataWirePayload` → `history_years` & backup | `src/utils/storage.js`, `src/utils/storageCache.js`, `src/utils/historySync.js` | Dokumen melebihi batas 1 MiB Firestore atau data kosong menimpa cloud |

## Modul AI Coach Logy
| Fitur | Pipeline (UI → Logic → Data/Sync) | File Kunci | Titik Rawan |
|---|---|---|---|
| Coach Logy Chat, Generator & Vision | `CoachLogyFloat` / `GymAIChat` → `aiAgent` / `aiGenerator` / `aiVision` → `logymAiChat`/`logymAiVision` → `ai_sessions` | `src/components/CoachLogyFloat.jsx`, `src/components/GymAIChat.jsx`, `src/utils/aiAgent.js`, `src/utils/aiGenerator.js`, `src/utils/aiVision.js`, `src/utils/chatSessions.js`, `functions/index.js` | Kuota harian `logym__aiUsage` atau halusinasi beban/rep |

## Modul Komunitas, Admin & Sistem
| Fitur | Pipeline (UI → Logic → Data/Sync) | File Kunci | Titik Rawan |
|---|---|---|---|
| Komunitas, Share Card & Moderasi | `CommunityTab` + `CreatePostModal` + `ShareCardGenerator` → API komunitas/follow/moderasi → `AdminDashboardModal` | `src/pages/CommunityTab.jsx`, `src/components/CreatePostModal.jsx`, `src/components/FollowListModal.jsx`, `src/components/UserProfileModal.jsx`, `src/components/SharedProfileView.jsx`, `src/components/ShareCardGenerator.jsx`, `src/components/ImageModal.jsx`, `src/components/NotificationPanel.jsx`, `src/components/ModerationPanel.jsx`, `src/modals/AdminDashboardModal.jsx`, `src/utils/communityApi.js`, `src/utils/followApi.js`, `src/utils/moderationApi.js` | Username permanen `logym_usernames` bentrok atau tombol download kartu |
| Auth, Settings, Notifikasi & OTA | `AuthPage` / `OnboardingFlow` / `SettingsModal` → `i18n`, `hexaPrefs`, `logyNotif`, `appCheck` → `UpdaterAlert` & Capgo OTA | `src/pages/AuthPage.jsx`, `src/pages/OnboardingFlow.jsx`, `src/components/SharedSteps.jsx`, `src/components/ScrollPicker.jsx`, `src/components/SwipeInput.jsx`, `src/components/Header.jsx`, `src/components/BottomNav.jsx`, `src/components/TabSlider.jsx`, `src/components/LogymToast.jsx`, `src/modals/ConfirmModal.jsx`, `src/modals/ProfileModal.jsx`, `src/modals/SettingsModal.jsx`, `src/modals/BugReportModal.jsx`, `src/modals/HelpModal.jsx`, `src/components/LegalModal.jsx`, `src/components/DeveloperTools.jsx`, `src/utils/i18n.js`, `src/locales/core.js`, `src/utils/hexaPrefs.js`, `src/utils/faqData.js`, `src/utils/logyNotif.js`, `src/utils/appCheck.js`, `src/components/UpdaterAlert.jsx`, `src/components/PwaInstallPrompt.jsx`, `src/hooks/useDialog.jsx`, `src/hooks/useSwipeStep.js` | AppCheck blokir dev atau aset APK/OTA tersalin ke Android |
