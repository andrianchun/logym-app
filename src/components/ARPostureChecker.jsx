import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  RefreshCw,
  Volume2,
  VolumeX,
  Play,
  Square,
  RotateCcw,
  Loader2,
  AlertTriangle,
  Camera,
} from 'lucide-react';
import exercise3dConfig from '../data/exercise3dConfig.json';
import { resolveExercise3DConfig } from '../utils/tempoEngine';
import { Exercise3DEngine } from '../utils/exercise3dEngine';
import {
  POSE_CONNECTIONS,
  extractUserJointAngles,
  evaluatePostureFrame,
  createRepCounter,
  updateRepCounter,
  sampleCalibrationFromLandmarks,
  finalizeCalibration,
  summarizePostureSession,
} from '../utils/postureScorer';
import { VoicePT } from '../utils/voicePT';

const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm';
const POSE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

const ORIENTATIONS = [
  { id: 'front', labelId: 'Depan', labelEn: 'Front' },
  { id: 'left', labelId: 'Samping Kiri', labelEn: 'Left Side' },
  { id: 'right', labelId: 'Samping Kanan', labelEn: 'Right Side' },
];

const getCoverTransform = (vw, vh, cw, ch) => {
  const safeVw = Math.max(1, vw);
  const safeVh = Math.max(1, vh);
  const scale = Math.max(cw / safeVw, ch / safeVh);
  const drawW = safeVw * scale;
  const drawH = safeVh * scale;
  return {
    drawW,
    drawH,
    offsetX: (cw - drawW) / 2,
    offsetY: (ch - drawH) / 2,
  };
};

const ARPostureChecker = ({
  exercise,
  onClose,
  t,
  lang,
  soundEnabled = true,
}) => {
  const isEn = Boolean(lang?.id && lang.id !== 'ID');
  const config = useMemo(
    () => resolveExercise3DConfig(exercise, exercise3dConfig),
    [exercise]
  );
  const isMirrorMode = !config;

  const containerRef = useRef(null);
  const cameraCanvasRef = useRef(null);
  const ghostCanvasRef = useRef(null);
  const overlayCanvasRef = useRef(null);

  // Off-DOM video element (Anti-IDM: never attached to DOM)
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const landmarkerRef = useRef(null);
  const engineRef = useRef(null);
  const voiceRef = useRef(null);
  const rafRef = useRef(null);
  const countdownTimerRef = useRef(null);
  const lastVideoTimeRef = useRef(-1);

  const stageRef = useRef('loading');
  const countdownSecRef = useRef(5);
  const facingModeRef = useRef('user');
  const orientationRef = useRef(
    config?.recommendedView === 'front' ? 'front' : 'left'
  );
  const calibSamplesRef = useRef([]);
  const repStateRef = useRef(createRepCounter());
  const isMountedRef = useRef(true);
  const bootTokenRef = useRef(0);
  const lastLandmarksRef = useRef(null);
  const lastJointStatusRef = useRef({});
  const sessionStatsRef = useRef({
    scores: [],
    cueCounts: {},
    lastHudSyncMs: 0,
    lastTempoCueUntilMs: 0,
    lastScore: null,
    lastReps: 0,
  });

  const [stage, setStage] = useState('loading'); // loading | error | setup | countdown | active | summary
  const [errorMsg, setErrorMsg] = useState('');
  const [facingMode, setFacingMode] = useState('user');
  const [muted, setMuted] = useState(!soundEnabled);
  const [orientation, setOrientation] = useState(
    () => (config?.recommendedView === 'front' ? 'front' : 'left')
  );
  const [countdownSec, setCountdownSec] = useState(5);
  const [hud, setHud] = useState({ score: null, reps: 0, cue: '' });
  const [summary, setSummary] = useState(null);

  useEffect(() => {
    stageRef.current = stage;
  }, [stage]);

  useEffect(() => {
    countdownSecRef.current = countdownSec;
  }, [countdownSec]);

  useEffect(() => {
    facingModeRef.current = facingMode;
  }, [facingMode]);

  useEffect(() => {
    orientationRef.current = orientation;
    if (engineRef.current) {
      engineRef.current.setGhostOrientation(orientation);
    }
  }, [orientation]);

  // Lock page scroll & handle Escape
  useEffect(() => {
    const origBodyOverflow = document.body.style.overflow;
    const origHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = origBodyOverflow;
      document.documentElement.style.overflow = origHtmlOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  // Initialize VoicePT
  useEffect(() => {
    const voice = new VoicePT({
      lang: isEn ? 'EN' : 'ID',
      cooldownMs: 3500,
      muted: !soundEnabled,
    });
    voiceRef.current = voice;
    return () => {
      voice.destroy();
      voiceRef.current = null;
    };
  }, [isEn, soundEnabled]);

  useEffect(() => {
    if (voiceRef.current) {
      voiceRef.current.setMuted(muted);
    }
  }, [muted]);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCameraStream = useCallback(
    async (mode) => {
      const token = bootTokenRef.current;
      stopCameraStream();
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          isEn
            ? 'Camera access is not supported on this browser.'
            : 'Akses kamera tidak didukung di peramban ini.'
        );
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: mode,
          width: { ideal: 720 },
          height: { ideal: 1280 },
        },
        audio: false,
      });
      if (!isMountedRef.current || bootTokenRef.current !== token) {
        stream.getTracks().forEach((tr) => tr.stop());
        return;
      }
      streamRef.current = stream;

      if (!videoRef.current) {
        const offDomVideo = document.createElement('video');
        offDomVideo.muted = true;
        offDomVideo.playsInline = true;
        offDomVideo.autoplay = true;
        videoRef.current = offDomVideo;
      }
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      lastVideoTimeRef.current = -1;
      lastLandmarksRef.current = null;
      lastJointStatusRef.current = {};
    },
    [isEn, stopCameraStream]
  );

  const bootResources = useCallback(async () => {
    const token = ++bootTokenRef.current;
    setStage('loading');
    setErrorMsg('');
    try {
      await startCameraStream(facingModeRef.current);
      if (!isMountedRef.current || bootTokenRef.current !== token) return;

      if (!landmarkerRef.current) {
        const { FilesetResolver, PoseLandmarker } = await import(
          '@mediapipe/tasks-vision'
        );
        if (!isMountedRef.current || bootTokenRef.current !== token) return;
        const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
        if (!isMountedRef.current || bootTokenRef.current !== token) return;
        let created;
        try {
          created = await PoseLandmarker.createFromOptions(
            vision,
            {
              baseOptions: {
                modelAssetPath: POSE_MODEL_URL,
                delegate: 'GPU',
              },
              runningMode: 'VIDEO',
              numPoses: 1,
            }
          );
        } catch (gpuErr) {
          created = await PoseLandmarker.createFromOptions(
            vision,
            {
              baseOptions: {
                modelAssetPath: POSE_MODEL_URL,
                delegate: 'CPU',
              },
              runningMode: 'VIDEO',
              numPoses: 1,
            }
          );
        }
        if (!isMountedRef.current || bootTokenRef.current !== token) {
          try { created?.close(); } catch (e) {}
          return;
        }
        landmarkerRef.current = created;
      }

      if (isMountedRef.current && bootTokenRef.current === token) {
        setStage('setup');
      }
    } catch (err) {
      if (!isMountedRef.current || bootTokenRef.current !== token) return;
      const msg =
        err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError'
          ? isEn
            ? 'Camera permission denied. Enable camera access to use Posture Check.'
            : 'Izin kamera ditolak. Aktifkan akses kamera untuk menggunakan Cek Postur.'
          : isEn
            ? 'Unable to load camera or pose model. Check connection and try again.'
            : 'Gagal memuat kamera atau model deteksi postur. Periksa koneksi lalu coba lagi.';
      setErrorMsg(msg);
      setStage('error');
    }
  }, [isEn, startCameraStream]);

  // Mount Ghost Coach Three.js engine when not in Mirror Mode
  useEffect(() => {
    if (isMirrorMode || !ghostCanvasRef.current || !config) return;
    let disposed = false;

    const engine = new Exercise3DEngine(ghostCanvasRef.current, {
      config,
      tempo: config.defaultTempo || [3, 1, 1, 0],
      ghostMode: true,
      autoPlay: false,
    });
    engineRef.current = engine;
    engine.setGhostOrientation(orientationRef.current);
    engine.load(config).then(() => {
      if (!disposed) {
        engine.resetTimeline();
      }
    });

    return () => {
      disposed = true;
      engine.dispose();
      engineRef.current = null;
    };
  }, [config, isMirrorMode]);

  useEffect(() => {
    isMountedRef.current = true;
    bootResources();
    return () => {
      isMountedRef.current = false;
      bootTokenRef.current += 1;
      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      stopCameraStream();
      if (landmarkerRef.current) {
        try {
          landmarkerRef.current.close();
        } catch (e) {}
        landmarkerRef.current = null;
      }
    };
  }, [bootResources, stopCameraStream]);

  // Main AR Render + MediaPipe Loop
  useEffect(() => {
    const renderLoop = () => {
      rafRef.current = requestAnimationFrame(renderLoop);

      const host = containerRef.current;
      const camCanvas = cameraCanvasRef.current;
      const ovCanvas = overlayCanvasRef.current;
      const vid = videoRef.current;
      if (!host || !camCanvas || !ovCanvas) return;

      const cw = host.clientWidth || 360;
      const ch = host.clientHeight || 640;
      if (camCanvas.width !== cw || camCanvas.height !== ch) {
        camCanvas.width = cw;
        camCanvas.height = ch;
        ovCanvas.width = cw;
        ovCanvas.height = ch;
      }

      const camCtx = camCanvas.getContext('2d');
      const ovCtx = ovCanvas.getContext('2d');
      ovCtx.clearRect(0, 0, cw, ch);

      if (!vid || vid.readyState < 2 || !vid.videoWidth) return;

      const isMirrored = facingModeRef.current === 'user';
      const { drawW, drawH, offsetX, offsetY } = getCoverTransform(
        vid.videoWidth,
        vid.videoHeight,
        cw,
        ch
      );

      // Layer 1: Paint camera frame onto bottom canvas
      camCtx.save();
      if (isMirrored) {
        camCtx.translate(cw, 0);
        camCtx.scale(-1, 1);
      }
      camCtx.drawImage(vid, offsetX, offsetY, drawW, drawH);
      camCtx.restore();

      // Layer 3: MediaPipe Pose detection & skeleton overlay
      const landmarker = landmarkerRef.current;
      const activeStage = stageRef.current;
      if (
        !landmarker ||
        (activeStage !== 'setup' &&
          activeStage !== 'countdown' &&
          activeStage !== 'active')
      ) {
        return;
      }

      let landmarks = lastLandmarksRef.current;
      let isNewFrame = false;
      if (vid.currentTime !== lastVideoTimeRef.current) {
        lastVideoTimeRef.current = vid.currentTime;
        isNewFrame = true;
        try {
          const res = landmarker.detectForVideo(vid, performance.now());
          landmarks = res?.landmarks?.[0] || null;
          lastLandmarksRef.current = landmarks;
        } catch (e) {
          landmarks = null;
          lastLandmarksRef.current = null;
        }
      }
      if (!landmarks) return;

      // Sample calibration during final 2 seconds of countdown
      if (isNewFrame && activeStage === 'countdown' && countdownSecRef.current <= 2) {
        const sample = sampleCalibrationFromLandmarks(landmarks);
        if (sample) calibSamplesRef.current.push(sample);
      }

      let jointStatus = lastJointStatusRef.current || {};
      if (isNewFrame && activeStage === 'active' && !isMirrorMode && config && engineRef.current) {
        const viewMode = orientationRef.current === 'front' ? 'front' : 'side';
        const userAngles = extractUserJointAngles(landmarks, viewMode);
        const ghostAngles = engineRef.current.getCurrentGhostJointAngles();
        const ghostFrame = engineRef.current.getCurrentFrame();

        const primaryJoint = config.primaryJoint || 'knee';
        const primaryRange = config.jointAngleRanges?.[primaryJoint] || [172, 85];
        const expectedEcc = (config.defaultTempo?.[0] ?? 2);
        repStateRef.current = updateRepCounter(
          repStateRef.current,
          userAngles?.[primaryJoint],
          primaryRange,
          expectedEcc,
          Date.now()
        );

        const evaluation = evaluatePostureFrame({
          userAngles,
          ghostAngles,
          trackedJoints: config.trackedJoints || ['hip', 'knee', 'shoulder'],
          exerciseKey: config.key,
          repProgress: ghostFrame?.repProgress ?? 0,
          lang: isEn ? 'EN' : 'ID',
          tempoFast: repStateRef.current.tempoFast,
        });

        jointStatus = evaluation.jointStatus;
        lastJointStatusRef.current = jointStatus;

        if (evaluation.score !== null) {
          sessionStatsRef.current.scores.push(evaluation.score);
        }
        if (evaluation.cue?.text) {
          const cueText = evaluation.cue.text;
          sessionStatsRef.current.cueCounts[cueText] =
            (sessionStatsRef.current.cueCounts[cueText] || 0) + 1;
          voiceRef.current?.speakCue(cueText);
        }

        const nowMs = performance.now();
        const isTempoFast = evaluation.cue?.key === 'tempo_fast';
        if (isTempoFast) {
          sessionStatsRef.current.lastTempoCueUntilMs = nowMs + 1500;
        }
        const holdTempoCue = nowMs < (sessionStatsRef.current.lastTempoCueUntilMs || 0);
        if (
          isTempoFast ||
          nowMs - sessionStatsRef.current.lastHudSyncMs > 180 ||
          repStateRef.current.repCount !== sessionStatsRef.current.lastReps
        ) {
          sessionStatsRef.current.lastHudSyncMs = nowMs;
          sessionStatsRef.current.lastReps = repStateRef.current.repCount;
          setHud(prev => ({
            score: evaluation.score,
            reps: repStateRef.current.repCount,
            cue: isTempoFast ? (evaluation.cue?.text || '') : (holdTempoCue ? prev.cue : (evaluation.cue?.text || '')),
          }));
        }
      } else if (activeStage !== 'active') {
        lastJointStatusRef.current = {};
        jointStatus = {};
      }

      // Draw skeleton lines (green = aligned / mirror mode, red = needs correction)
      const mapPoint = (lm) => {
        const rawX = offsetX + lm.x * drawW;
        return {
          x: isMirrored ? cw - rawX : rawX,
          y: offsetY + lm.y * drawH,
          vis: lm.visibility ?? 1,
        };
      };

      ovCtx.lineCap = 'round';
      ovCtx.lineWidth = 4;

      for (const edge of POSE_CONNECTIONS) {
        const p1 = landmarks[edge.from];
        const p2 = landmarks[edge.to];
        if (!p1 || !p2) continue;
        if ((p1.visibility ?? 1) < 0.35 || (p2.visibility ?? 1) < 0.35) continue;
        const a = mapPoint(p1);
        const b = mapPoint(p2);
        const isWarn = jointStatus[edge.joint] === 'warn';
        ovCtx.strokeStyle = isWarn ? '#F43F5E' : '#10B981';
        ovCtx.beginPath();
        ovCtx.moveTo(a.x, a.y);
        ovCtx.lineTo(b.x, b.y);
        ovCtx.stroke();
      }

      for (let i = 11; i <= 28; i += 1) {
        const lm = landmarks[i];
        if (!lm || (lm.visibility ?? 1) < 0.35) continue;
        const pt = mapPoint(lm);
        ovCtx.fillStyle = '#FFFFFF';
        ovCtx.beginPath();
        ovCtx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
        ovCtx.fill();
      }
    };

    rafRef.current = requestAnimationFrame(renderLoop);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [config, isEn, isMirrorMode]);

  const handleFlipCamera = async () => {
    const prevMode = facingModeRef.current;
    const nextMode = prevMode === 'user' ? 'environment' : 'user';
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setFacingMode(nextMode);
    facingModeRef.current = nextMode;
    try {
      await startCameraStream(nextMode);
    } catch (err) {
      setFacingMode(prevMode);
      facingModeRef.current = prevMode;
      try {
        await startCameraStream(prevMode);
      } catch (restoreErr) {
        setErrorMsg(
          isEn ? 'Failed to switch camera.' : 'Gagal mengganti kamera.'
        );
        setStage('error');
      }
    }
  };

  const handleStart = () => {
    if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
    calibSamplesRef.current = [];
    repStateRef.current = createRepCounter();
    sessionStatsRef.current = {
      scores: [],
      cueCounts: {},
      lastHudSyncMs: 0,
      lastScore: null,
      lastReps: 0,
    };
    setHud({ score: null, reps: 0, cue: '' });
    setSummary(null);

    if (engineRef.current) {
      engineRef.current.setGhostCalibration(null);
      engineRef.current.setPlaying(false);
      engineRef.current.resetTimeline();
    }

    let remaining = 5;
    setCountdownSec(remaining);
    countdownSecRef.current = remaining;
    setStage('countdown');
    voiceRef.current?.speakCountdown(String(remaining));

    countdownTimerRef.current = setInterval(() => {
      remaining -= 1;
      if (remaining > 0) {
        setCountdownSec(remaining);
        countdownSecRef.current = remaining;
        voiceRef.current?.speakCountdown(String(remaining));
      } else {
        clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
        if (engineRef.current) {
          if (calibSamplesRef.current.length > 0) {
            const locked = finalizeCalibration(calibSamplesRef.current);
            if (facingModeRef.current === 'user') {
              locked.offsetX = -locked.offsetX;
            }
            engineRef.current.setGhostCalibration(locked);
          }
          engineRef.current.resetTimeline();
          engineRef.current.setPlaying(true);
        }
        voiceRef.current?.speakCountdown(isEn ? 'Start' : 'Mulai');
        setStage('active');
      }
    }, 1000);
  };

  const handleFinish = () => {
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (engineRef.current) {
      engineRef.current.setPlaying(false);
    }
    const result = summarizePostureSession({
      scores: sessionStatsRef.current.scores,
      repCount: repStateRef.current.repCount,
      cueCounts: sessionStatsRef.current.cueCounts,
      lang: isEn ? 'EN' : 'ID',
      mirrorMode: isMirrorMode,
    });
    setSummary(result);
    setStage('summary');
  };

  return createPortal(
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[170] bg-black overflow-hidden overscroll-contain touch-none select-none"
    >
      {/* Layer 1: Live Camera Canvas (Zero <video> in DOM) */}
      <canvas ref={cameraCanvasRef} className="absolute inset-0 w-full h-full block" />

      {/* Layer 2: Transparent Three.js Ghost Coach */}
      {!isMirrorMode && (
        <canvas
          ref={ghostCanvasRef}
          className="absolute inset-0 w-full h-full block pointer-events-none"
        />
      )}

      {/* Layer 3: MediaPipe 2D Skeleton Overlay */}
      <canvas
        ref={overlayCanvasRef}
        className="absolute inset-0 w-full h-full block pointer-events-none"
      />

      {/* Top Bar */}
      <div className="pt-safe px-4 pb-3 absolute top-0 left-0 right-0 z-30 flex items-center justify-between gap-2 bg-gradient-to-b from-black/80 via-black/40 to-transparent">
        <div className="flex items-center gap-2 min-w-0">
          {stage === 'active' && !isMirrorMode ? (
            <div className="flex items-center gap-2">
              <span className="px-3.5 py-2 rounded-2xl bg-black/70 border border-white/15 text-white text-sm font-black backdrop-blur-md">
                {isEn ? 'Score' : 'Skor'} {hud.score ?? '--'}
              </span>
              <span className="px-3.5 py-2 rounded-2xl bg-black/70 border border-white/15 text-sky-300 text-sm font-black backdrop-blur-md">
                {hud.reps} {isEn ? 'Reps' : 'Rep'}
              </span>
            </div>
          ) : (
            <span className="px-3.5 py-2 rounded-2xl bg-black/70 border border-white/15 text-white text-sm font-bold truncate backdrop-blur-md">
              {isMirrorMode
                ? isEn
                  ? 'Mirror Mode'
                  : 'Mode Cermin'
                : exercise?.name || (isEn ? 'Posture Check' : 'Cek Postur')}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleFlipCamera}
            aria-label={isEn ? 'Flip Camera' : 'Ganti Kamera'}
            className="w-11 h-11 rounded-full bg-black/65 border border-white/15 text-white flex items-center justify-center backdrop-blur-md active:scale-95"
          >
            <RefreshCw size={20} />
          </button>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? (isEn ? 'Unmute Voice' : 'Nyalakan Suara') : (isEn ? 'Mute Voice' : 'Bisukan Suara')}
            className="w-11 h-11 rounded-full bg-black/65 border border-white/15 text-white flex items-center justify-center backdrop-blur-md active:scale-95"
          >
            {muted ? <VolumeX size={20} className="text-rose-400" /> : <Volume2 size={20} />}
          </button>
          <button
            type="button"
            data-close-modal="true"
            onClick={onClose}
            aria-label={isEn ? 'Close' : 'Tutup'}
            className="w-11 h-11 rounded-full bg-black/65 border border-white/15 text-white flex items-center justify-center backdrop-blur-md active:scale-95"
          >
            <X size={20} />
          </button>
        </div>
      </div>

      {/* Live Correction Banner */}
      {stage === 'active' && hud.cue && (
        <div className="absolute top-24 left-4 right-4 z-20 flex justify-center pointer-events-none">
          <div className="px-5 py-2.5 rounded-2xl bg-rose-500/90 text-white text-sm font-bold shadow-xl backdrop-blur-md">
            {hud.cue}
          </div>
        </div>
      )}

      {/* Loading Overlay */}
      {stage === 'loading' && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/85 text-white p-6 text-center gap-3">
          <Loader2 size={36} className="animate-spin text-sky-400" />
          <p className="body-lg font-bold">
            {isEn ? 'Preparing camera & AI posture...' : 'Menyiapkan kamera & AI postur...'}
          </p>
        </div>
      )}

      {/* Error Overlay */}
      {stage === 'error' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/85 p-6">
          <div className={`w-full max-w-sm rounded-3xl p-6 ${t?.bgCardSolid || 'bg-[#121a2f]'} border ${t?.border || 'border-white/10'} text-center space-y-4 shadow-2xl`}>
            <AlertTriangle size={36} className="mx-auto text-rose-500" />
            <p className={`body-md ${t?.textMain || 'text-white'}`}>{errorMsg}</p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 min-h-[48px] rounded-2xl bg-white/10 text-white text-sm font-bold"
              >
                {isEn ? 'Close' : 'Tutup'}
              </button>
              <button
                type="button"
                onClick={bootResources}
                className={`flex-1 min-h-[48px] rounded-2xl ${t?.bgAccent || 'bg-blue-600 text-white'} text-sm font-bold`}
              >
                {isEn ? 'Retry' : 'Coba Lagi'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Countdown Overlay */}
      {stage === 'countdown' && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center pointer-events-none gap-3">
          <div className="w-28 h-28 rounded-full bg-black/70 border-2 border-sky-400 flex items-center justify-center shadow-2xl backdrop-blur-md">
            <span className="text-white text-5xl font-black">{countdownSec}</span>
          </div>
          <p className="px-4 py-2 rounded-2xl bg-black/70 text-white text-sm font-bold backdrop-blur-md">
            {countdownSec <= 2
              ? isEn
                ? 'Hold standing pose for calibration'
                : 'Tahan posisi berdiri untuk kalibrasi'
              : isEn
                ? 'Step back until full body is visible'
                : 'Mundur hingga seluruh tubuh terlihat'}
          </p>
        </div>
      )}

      {/* Setup Bottom Controls */}
      {stage === 'setup' && (
        <div className="pb-safe px-4 pt-4 absolute bottom-0 left-0 right-0 z-30 bg-gradient-to-t from-black/95 via-black/75 to-transparent space-y-3">
          <div className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-black/60 border border-white/10 text-slate-200 text-sm font-semibold">
            <Camera size={18} className="shrink-0 text-sky-400" />
            <span>
              {isMirrorMode
                ? isEn
                  ? '3D guide unavailable for this exercise. Mirror skeleton mode active.'
                  : 'Panduan 3D belum tersedia. Mode cermin kerangka aktif.'
                : isEn
                  ? 'Place phone 2m away so head to feet are visible.'
                  : 'Posisikan HP ±2m agar seluruh badan dari kepala ke kaki terlihat.'}
            </span>
          </div>

          {!isMirrorMode && (
            <div className="flex items-center gap-2">
              {ORIENTATIONS.map((opt) => {
                const active = orientation === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setOrientation(opt.id)}
                    className={`flex-1 min-h-[44px] px-2 rounded-2xl text-sm font-bold border transition-[color,background-color,border-color,opacity,transform,box-shadow] ${
                      active
                        ? `${t?.bgAccent || 'bg-blue-600 text-white'} border-transparent shadow-lg`
                        : 'bg-black/65 text-slate-200 border-white/15'
                    }`}
                  >
                    {isEn ? opt.labelEn : opt.labelId}
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            onClick={handleStart}
            className={`w-full min-h-[52px] rounded-2xl ${t?.bgAccent || 'bg-blue-600 text-white'} body-lg font-black flex items-center justify-center gap-2 shadow-xl active:scale-95 transition`}
          >
            <Play size={20} className="fill-current" />
            {isEn ? 'Start' : 'Mulai'}
          </button>
        </div>
      )}

      {/* Active Bottom Controls */}
      {stage === 'active' && (
        <div className="pb-safe px-4 pt-4 absolute bottom-0 left-0 right-0 z-30 bg-gradient-to-t from-black/90 to-transparent">
          <button
            type="button"
            onClick={handleFinish}
            className="w-full min-h-[52px] rounded-2xl bg-rose-500 hover:bg-rose-600 text-white body-lg font-black flex items-center justify-center gap-2 shadow-xl active:scale-95 transition"
          >
            <Square size={18} className="fill-current" />
            {isEn ? 'Finish' : 'Selesai'}
          </button>
        </div>
      )}

      {/* Set Summary Modal */}
      {stage === 'summary' && summary && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 p-5">
          <div className={`w-full max-w-sm rounded-3xl p-6 ${t?.bgCardSolid || 'bg-[#121a2f]'} border ${t?.border || 'border-white/10'} shadow-2xl space-y-5`}>
            <h2 className={`h2 ${t?.textMain || 'text-white'} text-center`}>
              {isEn ? 'Set Summary' : 'Ringkasan Set'}
            </h2>

            {!summary.mirrorMode ? (
              <div className="grid grid-cols-2 gap-3">
                <div className={`p-4 rounded-2xl ${t?.bgSunken || 'bg-black/25'} text-center`}>
                  <p className={`text-sm font-semibold ${t?.textMuted || 'text-slate-400'}`}>
                    {isEn ? 'Avg Score' : 'Skor Rata-rata'}
                  </p>
                  <p className={`h1 ${t?.textAccent || 'text-sky-400'} mt-1`}>
                    {summary.avgScore}
                  </p>
                </div>
                <div className={`p-4 rounded-2xl ${t?.bgSunken || 'bg-black/25'} text-center`}>
                  <p className={`text-sm font-semibold ${t?.textMuted || 'text-slate-400'}`}>
                    {isEn ? 'Reps' : 'Repetisi'}
                  </p>
                  <p className={`h1 ${t?.textMain || 'text-white'} mt-1`}>
                    {summary.repCount}
                  </p>
                </div>
              </div>
            ) : (
              <div className={`p-4 rounded-2xl ${t?.bgSunken || 'bg-black/25'} text-center`}>
                <p className={`body-md ${t?.textMain || 'text-white'}`}>
                  {isEn ? 'Mirror session completed.' : 'Sesi mode cermin selesai.'}
                </p>
              </div>
            )}

            {summary.topCues.length > 0 && (
              <div className="space-y-2">
                <p className={`text-sm font-bold ${t?.textMuted || 'text-slate-400'}`}>
                  {isEn ? 'Key Corrections' : 'Catatan Koreksi'}
                </p>
                <ul className="space-y-2">
                  {summary.topCues.map((note, idx) => (
                    <li
                      key={idx}
                      className={`px-3.5 py-2.5 rounded-2xl ${t?.bgSunken || 'bg-black/25'} text-sm font-semibold ${t?.textMain || 'text-slate-100'}`}
                    >
                      {note}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={handleStart}
                className={`flex-1 min-h-[48px] rounded-2xl ${t?.btnBg || 'bg-white/10'} ${t?.textMain || 'text-white'} text-sm font-bold flex items-center justify-center gap-1.5`}
              >
                <RotateCcw size={16} />
                {isEn ? 'Repeat' : 'Ulangi'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className={`flex-1 min-h-[48px] rounded-2xl ${t?.bgAccent || 'bg-blue-600 text-white'} text-sm font-bold`}
              >
                {isEn ? 'Close' : 'Tutup'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
};

export default ARPostureChecker;
