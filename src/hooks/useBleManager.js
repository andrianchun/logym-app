import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { bleAvailable, connectAndListen, saveMeasurement } from '../utils/ble';

const SAVED_KEY = 'ble_devices';
const loadSaved = () => {
  try {
    const v = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch { return []; }
};
const persist = (list) => localStorage.setItem(SAVED_KEY, JSON.stringify(list));

export function useBleManager({ setHistory, userProfile }) {
  const [available, setAvailable] = useState(false);
  const [devices, setDevices] = useState(loadSaved);
  const [status, setStatus] = useState({});   // deviceId -> 'connecting' | 'listening'
  const [readings, setReadings] = useState({}); // deviceId -> hasil ukur terakhir
  const [errors, setErrors] = useState({});   // deviceId -> pesan
  const [warn, setWarn] = useState('');
  
  const stops = useRef({});                   // deviceId -> fungsi pemutus

  const patch = (setter, id, val) => setter((prev) => ({ ...prev, [id]: val }));

  useEffect(() => { bleAvailable().then(setAvailable); }, []);

  // Simpan referensi ke deps untuk callback saveMeasurement
  const deps = useRef({ setHistory, userProfile });
  useEffect(() => {
    deps.current = { setHistory, userProfile };
  }, [setHistory, userProfile]);

  // Queue untuk memastikan data BLE yang masuk bersamaan (seperti dari RACP memori lama)
  // diproses berurutan, tidak menimpa satu sama lain atau menyebabkan crash di Health Connect
  const queueRef = useRef(Promise.resolve());
  const mountedRef = useRef(true);
  const listenSeqRef = useRef({});

  const listen = useCallback(async (dev) => {
    const id = dev.deviceId;
    const seq = (listenSeqRef.current[id] || 0) + 1;
    listenSeqRef.current[id] = seq;
    patch(setErrors, id, ''); setWarn('');
    patch(setStatus, id, 'connecting');
    try {
      await stops.current[id]?.(); // jangan menumpuk langganan kalau ditekan dua kali
      const stopFn = await connectAndListen(id, (r) => {
        if (!mountedRef.current || listenSeqRef.current[id] !== seq) return;
        queueRef.current = queueRef.current.then(async () => {
          if (!mountedRef.current || listenSeqRef.current[id] !== seq) return;
          if (r.type === 'disconnected') { patch(setStatus, id, undefined); return; }
          try {
            // Gunakan deps terbaru agar kita tidak perlu re-subscribe BLE saat profil berubah
            const { setHistory: sh, userProfile: up } = deps.current;
            const res = await saveMeasurement(r, { setHistory: sh, userProfile: up });
            patch(setReadings, id, { ...r, ...(res?.patch || {}) });
            
            setDevices((prev) => {
              const next = prev.map((d) => (d.deviceId === id ? { ...d, kind: r.type } : d));
              persist(next);
              return next;
            });
            if (res?.hcOk) {
              setWarn('');
            } else {
              setWarn(res?.nativeApp 
                ? 'Tersimpan di Logym, tapi gagal menulis ke Health Connect. Pastikan Anda sudah memberi izin di Health Connect (Pengaturan -> Izin).'
                : 'Tersimpan di Logym. (Menulis ke Health Connect hanya didukung di aplikasi native Android, bukan browser)'
              );
            }
          } catch (e) {
            console.warn('[BLE] error onReading', e);
          }
        }).catch(err => console.error('[BLE] Queue error', err));
      });
      if (!mountedRef.current || listenSeqRef.current[id] !== seq) {
        await stopFn?.();
        return;
      }
      stops.current[id] = stopFn;
      patch(setStatus, id, 'listening');
    } catch (e) {
      if (!mountedRef.current || listenSeqRef.current[id] !== seq) return;
      if (e.message?.includes('already pending')) {
        // Abaikan
      } else {
        patch(setStatus, id, undefined);
        patch(setErrors, id, 'Gagal menyambung. Pastikan Bluetooth dan Lokasi nyala.');
      }
    }
  }, []);

  // Auto-connect saat app mount (Background Listener)
  useEffect(() => {
    mountedRef.current = true;
    if (available) {
      devices.forEach(dev => listen(dev));
    }
    // Cleanup pada unmount App
    return () => {
      mountedRef.current = false;
      Object.values(stops.current).forEach((s) => s?.());
    };
    // Hanya run sekali saat available true. Perubahan devices di-handle via manual add/forget.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [available]); 

  const addDevice = useCallback((dev) => {
    setDevices((prev) => {
      if (prev.find((d) => d.deviceId === dev.deviceId)) return prev;
      const next = [...prev, dev];
      persist(next);
      return next;
    });
    listen(dev);
  }, [listen]);

  const forgetDevice = useCallback(async (id) => {
    listenSeqRef.current[id] = (listenSeqRef.current[id] || 0) + 1;
    await stops.current[id]?.();
    delete stops.current[id];
    patch(setStatus, id, undefined);
    setDevices((prev) => {
      const next = prev.filter((d) => d.deviceId !== id);
      persist(next);
      return next;
    });
  }, []);

  // Indikator boolean hanya saat sedang proses menyambung (bukan 'listening' pasif)
  const isBleBusy = useMemo(() => {
    return Object.values(status).some(s => s === 'connecting');
  }, [status]);

  return useMemo(() => ({
    available,
    devices,
    status,
    readings,
    errors,
    warn,
    isBleBusy,
    addDevice,
    forgetDevice,
    listen,
    setWarn,
    setErrors
  }), [
    available,
    devices,
    status,
    readings,
    errors,
    warn,
    isBleBusy,
    addDevice,
    forgetDevice,
    listen
  ]);
}
