import { useState, useCallback, useEffect, useRef } from 'react';

export const useWakeLock = () => {
  const [isSupported] = useState(() => typeof navigator !== 'undefined' && 'wakeLock' in navigator);
  const wakeLockRef = useRef(null);
  const wantedLockRef = useRef(false);

  const requestWakeLock = useCallback(async () => {
    if (!isSupported) return false;
    wantedLockRef.current = true;
    try {
      if (wakeLockRef.current !== null) return true;
      const sentinel = await navigator.wakeLock.request('screen');
      if (!wantedLockRef.current) {
        sentinel.release().catch(() => {});
        return false;
      }
      wakeLockRef.current = sentinel;
      sentinel.addEventListener('release', () => {
        if (wakeLockRef.current === sentinel) {
          wakeLockRef.current = null;
        }
      });
      return true;
    } catch (err) {
      console.warn(`Wake Lock error: ${err.name}, ${err.message}`);
      wakeLockRef.current = null;
      return false;
    }
  }, [isSupported]);

  const releaseWakeLock = useCallback(async () => {
    wantedLockRef.current = false;
    if (!isSupported || !wakeLockRef.current) return;
    try {
      await wakeLockRef.current.release();
    } catch (err) {
      console.warn(`Wake Lock release error: ${err.name}, ${err.message}`);
    } finally {
      wakeLockRef.current = null;
    }
  }, [isSupported]);

  // Handle visibility changes (browser releases lock when hidden)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && wantedLockRef.current && !wakeLockRef.current) {
        // Re-request the lock if we wanted it locked but it was dropped (e.g. user minimized app and came back)
        requestWakeLock();
      }
    };

    if (isSupported) {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    return () => {
      if (isSupported) {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [isSupported, requestWakeLock]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      releaseWakeLock();
    };
  }, [releaseWakeLock]);

  return { requestWakeLock, releaseWakeLock, isSupported };
};
