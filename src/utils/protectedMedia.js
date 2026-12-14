// Utilitas dekode kontainer media terproteksi HXVD/HXAU (Anti-IDM)

const protectedBlobCache = new Map();
const protectedBlobInflight = new Map();
const MAX_PROTECTED_BLOB_CACHE = 12;

const cacheProtectedBlobUrl = (key, blobUrl) => {
  if (protectedBlobCache.has(key)) {
    protectedBlobCache.delete(key);
  }
  protectedBlobCache.set(key, blobUrl);
  while (protectedBlobCache.size > MAX_PROTECTED_BLOB_CACHE) {
    const oldestKey = protectedBlobCache.keys().next().value;
    const oldestUrl = protectedBlobCache.get(oldestKey);
    protectedBlobCache.delete(oldestKey);
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function' && String(oldestUrl).startsWith('blob:')) {
      try {
        URL.revokeObjectURL(oldestUrl);
      } catch {
        // ignore revoke failure
      }
    }
  }
};

export const toProtectedMediaUrl = (url) => {
  if (!url || typeof url !== 'string') return url;
  return url.replace(/\.(mp4|webm)($|\?)/i, '.hxdat$2');
};

export const unpackProtectedMediaBuffer = (rawAb) => {
  if (!rawAb || rawAb.byteLength < 9) return rawAb;
  const src = new Uint8Array(rawAb);
  const isHxAu =
    src[0] === 0x48 && src[1] === 0x58 && src[2] === 0x41 && src[3] === 0x55 && src[4] === 0x01;
  const isHxVd =
    src[0] === 0x48 && src[1] === 0x58 && src[2] === 0x56 && src[3] === 0x44 && src[4] === 0x01;
  if (!isHxAu && !isHxVd) return rawAb;

  const s0 = src[5];
  const s1 = src[6];
  const s2 = src[7];
  const len = src.length - 8;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    const mask = ((s0 + Math.imul(i, 31)) ^ s1 ^ (Math.imul(i >> 3, 17) + s2)) & 0xff;
    out[i] = src[8 + i] ^ mask;
  }
  return out.buffer;
};

const looksLikeHtmlFallback = (ab) => {
  if (!ab || ab.byteLength < 16) return true;
  const head = new Uint8Array(ab, 0, Math.min(32, ab.byteLength));
  const text = String.fromCharCode(...head).trimStart().toLowerCase();
  return text.startsWith('<!doctype') || text.startsWith('<html');
};

export const loadProtectedVideoBlobUrl = async (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new Error('URL media kosong');
  }
  if (rawUrl.startsWith('blob:') || rawUrl.startsWith('data:')) {
    return rawUrl;
  }

  const safeUrl = toProtectedMediaUrl(rawUrl);
  if (protectedBlobCache.has(safeUrl)) {
    const cachedUrl = protectedBlobCache.get(safeUrl);
    protectedBlobCache.delete(safeUrl);
    protectedBlobCache.set(safeUrl, cachedUrl);
    return cachedUrl;
  }
  if (protectedBlobInflight.has(safeUrl)) return protectedBlobInflight.get(safeUrl);

  const task = (async () => {
    try {
      const res = await fetch(safeUrl, {
        credentials: 'same-origin',
        headers: { Accept: 'text/plain, */*;q=0.1' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) throw new Error('HTML fallback bukan aset media');

      const rawAb = await res.arrayBuffer();
      const cleanAb = unpackProtectedMediaBuffer(rawAb);
      if (looksLikeHtmlFallback(cleanAb)) throw new Error('Payload media tidak valid');

      const isWebm = rawUrl.toLowerCase().includes('webm');
      const blob = new Blob([cleanAb], { type: isWebm ? 'video/webm' : 'video/mp4' });
      const blobUrl = URL.createObjectURL(blob);
      cacheProtectedBlobUrl(safeUrl, blobUrl);
      return blobUrl;
    } finally {
      protectedBlobInflight.delete(safeUrl);
    }
  })();

  protectedBlobInflight.set(safeUrl, task);
  return task;
};
