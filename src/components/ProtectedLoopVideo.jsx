import React, { useEffect, useRef, useState } from 'react';
import { loadProtectedVideoBlobUrl } from '../utils/protectedMedia';

/**
 * Pemutar video loop terproteksi: elemen <video> dibuat off-DOM (hanya di memori)
 * dan digambar ke <canvas>, sehingga 0 elemen <video> ada di pohon DOM (Anti-IDM).
 */
const ProtectedLoopVideo = ({
  src,
  poster = '',
  active = true,
  onError,
  className = '',
}) => {
  const canvasRef = useRef(null);
  const videoRef = useRef(null);
  const activeRef = useRef(active);
  const onErrorRef = useRef(onError);
  const [hasFrame, setHasFrame] = useState(false);

  activeRef.current = active;
  onErrorRef.current = onError;

  useEffect(() => {
    let disposed = false;
    let rafId = 0;

    // Headless off-DOM video decoder (jangan pernah appendChild ke DOM)
    const offVideo = document.createElement('video');
    offVideo.defaultMuted = true;
    offVideo.muted = true;
    offVideo.loop = true;
    offVideo.playsInline = true;
    offVideo.preload = 'auto';
    videoRef.current = offVideo;
    setHasFrame(false);

    const drawFrame = () => {
      if (disposed) return;
      const canvas = canvasRef.current;
      if (canvas && offVideo.readyState >= 2 && offVideo.videoWidth > 0 && offVideo.videoHeight > 0) {
        if (canvas.width !== offVideo.videoWidth || canvas.height !== offVideo.videoHeight) {
          canvas.width = offVideo.videoWidth;
          canvas.height = offVideo.videoHeight;
        }
        const ctx = canvas.getContext('2d', { alpha: false });
        if (ctx) {
          try {
            ctx.drawImage(offVideo, 0, 0, canvas.width, canvas.height);
            setHasFrame((prev) => (prev ? prev : true));
          } catch {}
        }
      }
      if (activeRef.current && !offVideo.paused) {
        rafId = requestAnimationFrame(drawFrame);
      } else {
        rafId = 0;
      }
    };

    const ensureLoop = () => {
      if (!disposed && !rafId) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    const handleLoadedData = () => {
      if (disposed) return;
      drawFrame();
      if (activeRef.current) {
        offVideo.play().then(ensureLoop).catch(() => {});
      }
    };

    const handlePlay = () => ensureLoop();
    const handleError = () => {
      if (!disposed) onErrorRef.current?.();
    };

    offVideo.addEventListener('loadeddata', handleLoadedData);
    offVideo.addEventListener('play', handlePlay);
    offVideo.addEventListener('error', handleError);

    loadProtectedVideoBlobUrl(src)
      .then((blobUrl) => {
        if (disposed) return;
        offVideo.src = blobUrl;
        offVideo.load();
        if (activeRef.current) {
          offVideo.play().then(ensureLoop).catch(() => {});
        }
      })
      .catch(() => {
        if (!disposed) onErrorRef.current?.();
      });

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      offVideo.removeEventListener('loadeddata', handleLoadedData);
      offVideo.removeEventListener('play', handlePlay);
      offVideo.removeEventListener('error', handleError);
      try {
        offVideo.pause();
        offVideo.removeAttribute('src');
        offVideo.load();
      } catch {}
      videoRef.current = null;
    };
  }, [src]);

  useEffect(() => {
    const offVideo = videoRef.current;
    if (!offVideo) return;
    if (active) {
      offVideo.play().catch(() => {});
    } else {
      offVideo.pause();
    }
  }, [active]);

  return (
    <>
      {!hasFrame && poster && (
        <img
          src={poster}
          alt=""
          aria-hidden="true"
          className={className}
        />
      )}
      <canvas
        ref={canvasRef}
        onContextMenu={(e) => {
          e.preventDefault();
          return false;
        }}
        className={`${className} ${hasFrame ? 'opacity-100' : 'opacity-0'}`}
      />
    </>
  );
};

export default ProtectedLoopVideo;
