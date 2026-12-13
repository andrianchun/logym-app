#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WORLD_LANGUAGES } from '../src/utils/i18n.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'src');
const ID_LOCALE_PATH = path.join(ROOT, 'src', 'locales', 'id.json');
const EN_LOCALE_PATH = path.join(ROOT, 'src', 'locales', 'en.json');
const CORE_LOCALES_JS_PATH = path.join(ROOT, 'src', 'locales', 'core.js');
const PUBLIC_LOCALES_DIR = path.join(ROOT, 'public', 'locales');
const CACHE_PATH = path.join(ROOT, 'tools', '.locales-cache.json');

const PROTECTED_TERMS = [
  'Health Connect',
  'Coach Logy',
  'LOGYM',
  'Logym',
  'Lomeal',
  'Google',
  'Firebase',
  'Firestore',
  '10RM',
  '1RM',
  'SpO2',
  'BMI',
  'BMR',
  'BPM',
  'RPE',
  'RIR',
  'HRV',
  'RHR',
  'JSON',
  'OTA',
  'BLE',
];

const EXCLUDED_FILES = new Set([
  'constants.js',
  'aiAgent.js',
  'aiVision.js',
  'moderationApi.js',
  'exercise3dEngine.js',
  'i18n.js',
  'DeveloperTools.jsx',
  'LanguageFlag.jsx',
]);
const EXCLUDED_DIRS = new Set(['locales', 'react-body-highlighter']);

const CODE_TOKENS = new Set([
  'GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS', 'ID', 'EN', 'UTF-8',
  '2d', 'webgl', 'canvas', 'svg', 'img', 'div', 'span', 'button', 'input',
  'click', 'change', 'submit', 'keydown', 'keyup', 'keypress', 'mousedown', 'mouseup', 'mousemove', 'mouseleave',
  'touchstart', 'touchmove', 'touchend', 'touchcancel', 'pointerdown', 'pointermove', 'pointerup',
  'scroll', 'resize', 'focus', 'blur', 'load', 'error', 'online', 'offline',
  'visibilitychange', 'beforeinstallprompt', 'appinstalled', 'popstate', 'storage',
  'application/json', 'text/plain', 'image/jpeg', 'image/png', 'image/webp',
  'noopener', 'noreferrer', 'anonymous', 'use-credentials', 'no-store', 'no-cache',
  'smooth', 'instant', 'auto', 'none', 'hidden', 'visible', 'contain', 'cover', 'pointer', 'default',
  'monotone', 'horizontal', 'vertical', 'preserveStartEnd', 'insideLeft', 'insideRight',
  'Roboto', 'Inter', 'Arial', 'sans-serif', 'monospace', 'numeric', '2-digit', 'short', 'long', 'medium', 'narrow',
  'AbortError', 'SyntaxError', 'TypeError', 'FirebaseError', 'QuotaExceededError',
]);

const CURATED_EN_OVERRIDES = {
  // Tombol sesi & workout
  'LANJUTKAN LATIHAN': 'RESUME WORKOUT',
  'Lanjutkan Latihan': 'Resume Workout',
  'MULAI LATIHAN': 'START WORKOUT',
  'Mulai Latihan': 'Start Workout',
  'MULAI EKSTRA': 'START EXTRA',
  'Edit Latihan': 'Edit Workout',
  'Edit Riwayat': 'Edit History',
  'Terjadwal': 'Scheduled',
  'Belum disimpan': 'Unsaved',
  'Sedang Berlangsung': 'In Progress',
  'Sedang berlangsung': 'In progress',
  '+ Tambah Sesi': '+ Add Session',
  '+ Ulangi 7 Hari Lalu': '+ Repeat 7 Days Ago',
  'SELESAI SET': 'FINISH SET',
  'ISTIRAHAT': 'REST',
  'Setara ~': 'Equivalent to ~',
  // Grafik Progres & 10RM
  '* Berdasarkan estimasi 10RM.': '* Based on estimated 10RM.',
  '* Berdasarkan total volume beban (kg × reps).': '* Based on total load volume (kg × reps).',
  '* 1RM (One-Rep Max): Estimasi beban maksimal 1 repetisi berdasarkan set terberat Anda (rumus Epley).': '* 1RM (One-Rep Max): Estimated 1-rep max load based on your heaviest set (Epley formula).',
  // Kartu Recovery, Skor Energi, & Grafik Per Jam
  'Semalam': 'Last Night',
  'Sekarang': 'Now',
  'Saat Ini': 'Current',
  'Harian': 'Daily',
  'Per Jam': 'Hourly',
  'Rata-rata harian': 'Daily average',
  'Sangat Baik': 'Excellent',
  'Baik': 'Good',
  'Cukup': 'Fair',
  'Butuh Perhatian': 'Needs Attention',
  'Bangun Tidur': 'Wake Up',
  'Puncak': 'Peak',
  'Tanpa Kafein': 'No Caffeine',
  'Energi Per Jam': 'Hourly Energy',
  'Lelah Latihan': 'Workout Fatigue',
  'Saat ini · Rata-rata {v0}': 'Current · Avg {v0}',
  'Terbantu {v0} (+{v1} poin), namun cadangan tidur tetap perlu dijaga.': 'Boosted by {v0} (+{v1} pts), but keep watching your sleep reserve.',
  'Energi terangkat +{v0} poin dari {v1}. Kondisi siap hajar sesi latihan.': 'Energy boosted +{v0} pts from {v1}. Ready to crush your workout.',
  // Durasi & satuan (templates & statis)
  '{v0}j {v1}m': '{v0}h {v1}m',
  '{v0} jam {v1} menit': '{v0}h {v1}m',
  '{v0} jam {v1} mnt': '{v0}h {v1}m',
  '{v0} jam': '{v0} hrs',
  '{v0} Jam': '{v0} Hours',
  '{v0} menit': '{v0} min',
  '{v0} Menit': '{v0} Min',
  '{v0} detik': '{v0} sec',
  '{v0} Detik': '{v0} Sec',
  '{v0} Menit {v1} Detik': '{v0} Min {v1} Sec',
  '{v0} mnt': '{v0} min',
  '{v0} dtk': '{v0} sec',
  '{v0}x, total {v1} dtk': '{v0}x, total {v1} sec',
  '{v0}x, total {v1} mnt': '{v0}x, total {v1} min',
  '{v0} mnt lalu': '{v0} min ago',
  '{v0} jam lalu': '{v0} hrs ago',
  '{v0} hari lalu': '{v0} days ago',
  '{v0} hr lalu': '{v0}d ago',
  '{v0} bln lalu': '{v0}mo ago',
  // Equipment & jenis latihan (constants.js)
  'Total Plat (2 Sisi)': 'Total Plates (Both Sides)',
  'Beban 1 Sisi': 'Weight (1 Side)',
  'Beban 1 Sisi / Pin': '1-Side Weight / Pin',
  'Angka di Pin': 'Pin Weight',
  'Beban Tambahan': 'Added Weight',
  'Bantuan Pin': 'Assisted Weight',
  'Ketikan total plat': 'Enter total plates',
  'Ketikan beban 1 sisi': 'Enter 1-side weight',
  'Ketikan beban 1 sisi / pin': 'Enter 1-side weight / pin',
  'Ketikan angka di pin': 'Enter pin weight',
  'Ketikan beban tambahan': 'Enter added weight',
  'Beban bantuan': 'Assisted weight',
  'Beban & Repetisi': 'Weight & Reps',
  'Repetisi': 'Reps',
  'Durasi': 'Duration',
  'Kardio (Jarak & Waktu)': 'Cardio (Distance & Time)',
  'Program Default': 'Default Program',
};

const EXPLICIT_CONSTANTS_PHRASES = [
  'Total Plat (2 Sisi)',
  'Beban 1 Sisi',
  'Beban 1 Sisi / Pin',
  'Angka di Pin',
  'Beban Tambahan',
  'Bantuan Pin',
  'Ketikan total plat',
  'Ketikan beban 1 sisi',
  'Ketikan beban 1 sisi / pin',
  'Ketikan angka di pin',
  'Ketikan beban tambahan',
  'Beban bantuan',
  'Beban & Repetisi',
  'Repetisi',
  'Durasi',
  'Kardio (Jarak & Waktu)',
  'Program Default',
  'Dada Atas', 'Dada Tengah', 'Dada Bawah',
  'Punggung Atas', 'Punggung Bawah', 'Sayap (Lats)',
  'Deltoid Depan', 'Deltoid Samping', 'Deltoid Belakang',
  'Leher', 'Lengan Bawah', 'Paha Dpn', 'Paha Blk', 'Bokong',
  'Paha Dlm', 'Paha Luar', 'Betis', 'Perut / Core', 'Kardio', 'Seluruh Tubuh',
];

const EXPLICIT_TEMPLATES = [
  '{v0}j {v1}m',
  '{v0} jam {v1} menit',
  '{v0} jam {v1} mnt',
  '{v0} jam',
  '{v0} Jam',
  '{v0} menit',
  '{v0} Menit',
  '{v0} detik',
  '{v0} Detik',
  '{v0} mnt',
  '{v0} dtk',
  '{v0} hari',
  '{v0} minggu',
  '{v0} bulan',
  '{v0} sesi',
  '{v0} latihan',
  '{v0} program',
  '{v0} tanggal',
];

function walkSrc(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      walkSrc(full, out);
      continue;
    }
    if (!/\.(js|jsx)$/.test(entry.name) || /\.test\./.test(entry.name)) continue;
    if (EXCLUDED_FILES.has(entry.name)) continue;
    out.push(full);
  }
  return out;
}

function isTailwindOrCode(s, isTemplate = false) {
  if (!s || typeof s !== 'string' || CODE_TOKENS.has(s) || s.length < 2 || s.length > 240) return true;
  if (!/[A-Za-zÀ-ÿ]/.test(s)) return true;
  if (/^(https?:|mailto:|tel:|data:|blob:|file:|ws:|wss:|\/|\.\/|\.\.\/|#|@capacitor|@capgo|@firebase|AIzaSy)/.test(s)) return true;
  if (/^[),:;.]/.test(s) && !/^\.\.\./.test(s)) return true;
  if (/&&|\|\||rgb\(|rgba\(|hsla?\(|display-mode:|\.json,|\|monday\|/i.test(s)) return true;
  if (/^\d+(?:%|px|rem|em|vh|vw|\s+\d+px)\b/.test(s)) return true;
  if (/^(logym_|lyfit_|lyfeat_|__|hc_|edb-|prog-|plan-|routine_|manual_|adhoc_|completed_|projected_|bio-detail-|exercise-card-|workout-card-|session-|colorHr-|workout_daily_|\(darurat-|\(sync\))/.test(s)) return true;
  if (!isTemplate && (/[{};=$<>\\]|=>|\$\{/.test(s))) return true;
  if (isTemplate && (/[;$<>\\]|=>/.test(s))) return true;
  if (/\.(js|jsx|mjs|cjs|json|css|webp|png|jpg|jpeg|svg|glb|hxdat|binz|mp3|wav|mp4|webm|html|apk|pdf)$/i.test(s)) return true;
  if (/^[MmLlHhVvCcSsQqTtAaZz0-9 ,.-]+$/.test(s) && /\d/.test(s)) return true;
  if (/^(?:calc\(|max\(|min\(|env\(|var\(|url\(|linear-gradient|radial-gradient|translate[XY3d]*\(|scale[XY]*\(|rotate\(|repeat\(|minmax\(|\d+px\b|\d+rem\b|\d+vh\b|\d+ms\b|1px\s)/.test(s)) return true;
  if (/^\[data-|^\(max-width|^\(min-width|^@media|^'Inter'/.test(s)) return true;
  const words = s.replace(/\{v\d+\}/g, '').trim().split(/\s+/).filter(Boolean);
  const twLike = words.filter((w) => /^(?:!?-?(?:flex|grid|block|inline|hidden|relative|absolute|fixed|sticky|inset|top|bottom|left|right|z|w|h|min-w|max-w|min-h|max-h|p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|space-[xy]|rounded|border|bg|from|via|to|text|font|tracking|leading|shadow|ring|outline|opacity|transition|duration|ease|delay|animate|scale|rotate|translate|cursor|select|pointer-events|overflow|overscroll|whitespace|truncate|break|items|justify|content|self|place|order|col|row|aspect|object|fill|stroke|backdrop|blur|drop-shadow|tabular-nums|antialiased|uppercase|lowercase|capitalize|italic|not-italic|underline|line-through|no-underline|sr-only|touch-manipulation|pb-safe|pt-safe|no-scrollbar|glass-nav|body-sm|body-md|body-lg|caption|h1|h2|h3)(?:$|[-/[\]:]))|^(?:sm|md|lg|xl|2xl|dark|hover|focus|active|disabled|group|peer):/.test(w));
  if (words.length > 0 && twLike.length >= Math.ceil(words.length * 0.5)) return true;
  if (!isTemplate && !/\s/.test(s)) {
    if (/^[a-z0-9_.:/-]+$/.test(s)) return true;
    if (/^[a-z]+[A-Z][A-Za-z0-9]*$/.test(s)) return true;
    if (/^[A-Z0-9_]+$/.test(s) && (s.includes('_') || s.length > 12)) return true;
    if (/^[A-Za-z0-9]+-[A-Za-z0-9-]+$/.test(s) && !/^(?:Warm-up|Cool-down|Non-aktif|Rata-rata|Per-sisi|Full-body|Push-up|Pull-up|Sit-up|Chin-up|Step-up|Check-in)$/i.test(s)) return true;
  }
  if (/^(?:users|logym_users|history_years|active_sessions|community_posts|bug_reports|auto_backups|scores\.)\b/.test(s)) return true;
  return false;
}

function isCleanTemplate(norm) {
  if (isTailwindOrCode(norm, true)) return false;
  if (/^(?:HTTP |\[Auto-|plan|prog|routine|session|exercise-card|workout-card|bio-detail|colorHr|dot-|url-|photo-|file-|blank-|list-|prop_|edb-|dummy_|gym_|migrated_|manual_|adhoc_|completed_|action_|moved_|repeat_|plateau_|readiness_|wellness_checked_|extra-|new-|ss-|ex-|ex_|y-|nm:|d\{v0\})/.test(norm)) return false;
  if (/(?:_pointWidth|\.png$|\.jpg$|\.json$|shrink-0|\?t=|\?v=|&v=|T00:00|T12:00|T23:59|T\{v\d+\}:|00Z$)/.test(norm)) return false;
  if (/^(?:~?\{v0\}\s*(?:kg|km|cm|kcal|bpm)|@\{v0\}kg|\{v0\}(?:ms|s|k)|\{v0\}x\{v1\}|\{v0\}\s*[x×]\s*\{v1\}s|\{v0\}\s*x\s*\{v1\}\s*x\s*\{v2\}kg)$/i.test(norm)) return false;
  const staticOnly = norm.replace(/\{v\d+\}/g, ' ').replace(/\s+/g, ' ').trim();
  return /[A-Za-z]{2,}/.test(staticOnly) || /^\{v0\}j\s+\{v1\}m$/.test(norm);
}

function tokenizeContent(content, phrases, templates) {
  const code = content
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?/gm, '')
    .replace(/^\s*import\s+['"][^'"]+['"];?/gm, '');

  const n = code.length;
  let i = 0;
  while (i < n) {
    const ch = code[i];
    if (ch === "'" || ch === '"') {
      const before = code.slice(Math.max(0, i - 28), i);
      const isConsole = /console\.(?:log|warn|error|info|debug)\s*\(\s*$/.test(before);
      const quote = ch;
      i++;
      let buf = '';
      let valid = true;
      while (i < n && code[i] !== quote) {
        if (code[i] === '\n' || code[i] === '\r') { valid = false; break; }
        if (code[i] === '\\') {
          const next = code[i + 1];
          buf += (next === 'n' || next === 't') ? ' ' : (next || '');
          i += 2;
          continue;
        }
        buf += code[i++];
      }
      if (code[i] === quote) i++;
      if (valid && !isConsole) {
        const s = buf.replace(/\s+/g, ' ').trim();
        if (!isTailwindOrCode(s, false)) phrases.add(s);
      }
      continue;
    }
    if (ch === '`') {
      const before = code.slice(Math.max(0, i - 28), i);
      const isConsole = /console\.(?:log|warn|error|info|debug)\s*\(\s*$/.test(before);
      i++;
      const parts = [''];
      const exprs = [];
      while (i < n && code[i] !== '`') {
        if (code[i] === '\\') {
          const next = code[i + 1];
          parts[parts.length - 1] += (next === 'n' || next === 't') ? ' ' : (next || '');
          i += 2;
          continue;
        }
        if (code[i] === '$' && code[i + 1] === '{') {
          i += 2;
          let depth = 1;
          while (i < n && depth > 0) {
            if (code[i] === "'" || code[i] === '"' || code[i] === '`') {
              const q = code[i++];
              let inner = '';
              while (i < n && code[i] !== q) {
                if (code[i] === '\\') { inner += code[i + 1] || ''; i += 2; continue; }
                inner += code[i++];
              }
              if (code[i] === q) i++;
              const sInner = inner.replace(/\s+/g, ' ').trim();
              if (q !== '`' && !isTailwindOrCode(sInner, false)) phrases.add(sInner);
              continue;
            }
            if (code[i] === '{') depth++;
            else if (code[i] === '}') { depth--; if (depth === 0) { i++; break; } }
            i++;
          }
          exprs.push(true);
          parts.push('');
          continue;
        }
        parts[parts.length - 1] += code[i++];
      }
      if (code[i] === '`') i++;
      if (!isConsole) {
        if (exprs.length === 0) {
          const s = parts[0].replace(/\s+/g, ' ').trim();
          if (!isTailwindOrCode(s, false)) phrases.add(s);
        } else if (exprs.length <= 5) {
          let built = '';
          for (let k = 0; k < parts.length; k++) {
            built += parts[k];
            if (k < exprs.length) built += `{v${k}}`;
          }
          const norm = built.replace(/\s+/g, ' ').trim();
          if (isCleanTemplate(norm)) templates.add(norm);
        }
      }
      continue;
    }
    i++;
  }

  let m;
  const codeNoArrow = code.replace(/=>/g, '  ');
  const jsxSimpleRe = />([^<>{}()=;\\]+)(?=<\/?[A-Za-z])/g;
  while ((m = jsxSimpleRe.exec(codeNoArrow)) !== null) {
    const s = m[1].replace(/\s+/g, ' ').trim();
    if (!isTailwindOrCode(s, false)) phrases.add(s);
  }

  const jsxTextRe = /<\/?[A-Za-z][A-Za-z0-9.]*(?:\s+[^<>]*?)?>([^<>{}()]+)(?=<\/?[A-Za-z])/g;
  while ((m = jsxTextRe.exec(codeNoArrow)) !== null) {
    const s = m[1].replace(/\s+/g, ' ').trim();
    if (!isTailwindOrCode(s, false)) phrases.add(s);
  }

  const jsxOpenSiblingRe = /<[A-Za-z][A-Za-z0-9.]*(?:\s+[^<>]*?)?>([^<>{}();=&|?\n]+?)\{/g;
  while ((m = jsxOpenSiblingRe.exec(codeNoArrow)) !== null) {
    const s = m[1].replace(/\s+/g, ' ').trim();
    if (s.length >= 2 && /[A-Za-z]{2,}/.test(s) && !isTailwindOrCode(s, false)) phrases.add(s);
  }

  const jsxCloseSiblingRe = /\}([^<>{}();=&|?\n]+?)(?=<\/[A-Za-z])/g;
  while ((m = jsxCloseSiblingRe.exec(codeNoArrow)) !== null) {
    const s = m[1].replace(/\s+/g, ' ').trim();
    if (s.length >= 2 && /[A-Za-z]{2,}/.test(s) && !isTailwindOrCode(s, false)) phrases.add(s);
  }
}

function extractUiPhrases(files) {
  const phrases = new Set(EXPLICIT_CONSTANTS_PHRASES);
  const templates = new Set(EXPLICIT_TEMPLATES);

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    tokenizeContent(content, phrases, templates);
  }

  return {
    phrases: [...phrases].sort((a, b) => a.localeCompare(b)),
    templates: [...templates].sort((a, b) => a.localeCompare(b)),
  };
}

function protectText(text) {
  const tokens = [];
  let out = text.replace(/\{[a-zA-Z0-9_]+\}/g, (match) => {
    const idx = tokens.length;
    tokens.push(match);
    return `__TOK${idx}__`;
  });

  const sortedTerms = [...PROTECTED_TERMS].sort((a, b) => b.length - a.length);
  for (const term of sortedTerms) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, 'g');
    out = out.replace(re, (match) => {
      const idx = tokens.length;
      tokens.push(match);
      return `__TOK${idx}__`;
    });
  }

  return { masked: out, tokens };
}

function restoreText(text, tokens) {
  return String(text || '')
    .replace(/_*\s*(?:TOK|ТОК|टोक|ต็อก)\s*(\d+)\s*_*/gi, (m, num) => {
      const val = tokens[Number(num)];
      return val !== undefined ? val : m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchTranslateBatch(gtCode, maskedItems, attempt = 0) {
  const tl = encodeURIComponent(gtCode);
  const endpoints = [
    `https://translate.googleapis.com/translate_a/t?client=gtx&sl=id&tl=${tl}`,
    `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=id&tl=${tl}`,
  ];
  const url = endpoints[attempt % endpoints.length];
  const params = new URLSearchParams();
  for (const item of maskedItems) {
    params.append('q', item);
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent': 'Mozilla/5.0',
      },
      body: params.toString(),
    });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status} (${url})`);
      err.status = res.status;
      throw err;
    }
    const data = await res.json();
    const arr = Array.isArray(data)
      ? data.map((x) => (Array.isArray(x) ? String(x[0] || '') : String(x || '')).trim())
      : [String(data || '').trim()];
    return arr;
  } catch (err) {
    if (attempt < 5) {
      await sleep(1500 * (attempt + 1));
      return fetchTranslateBatch(gtCode, maskedItems, attempt + 1);
    }
    throw err;
  }
}

async function translateBatchArray(gtCode, maskedItems) {
  if (maskedItems.length === 0) return [];
  const arr = await fetchTranslateBatch(gtCode, maskedItems);
  if (arr.length === maskedItems.length) {
    return arr;
  }
  if (maskedItems.length === 1) {
    return [arr[0] || maskedItems[0]];
  }
  const mid = Math.ceil(maskedItems.length / 2);
  const left = await translateBatchArray(gtCode, maskedItems.slice(0, mid));
  const right = await translateBatchArray(gtCode, maskedItems.slice(mid));
  return [...left, ...right];
}

function makeChunks(entries, maxChars = 3500, maxItems = 70) {
  const chunks = [];
  let cur = [];
  let len = 0;

  for (const item of entries) {
    const itemLen = item.masked.length + 1;
    if (cur.length > 0 && (len + itemLen > maxChars || cur.length >= maxItems)) {
      chunks.push(cur);
      cur = [];
      len = 0;
    }
    cur.push(item);
    len += itemLen;
  }
  if (cur.length > 0) chunks.push(cur);
  return chunks;
}

async function translateAllStrings(gtCode, sourceStrings, cacheForLang) {
  const results = {};
  const missing = [];

  for (const src of sourceStrings) {
    const hash = crypto.createHash('sha256').update(src).digest('hex').slice(0, 16);
    const hit = cacheForLang[src];
    if (hit && hit.h === hash && typeof hit.v === 'string' && hit.v.length > 0) {
      const { tokens } = protectText(src);
      const repaired = tokens.length > 0 ? restoreText(hit.v, tokens) : hit.v;
      if (repaired !== hit.v) hit.v = repaired;
      results[src] = repaired;
    } else {
      const { masked, tokens } = protectText(src);
      missing.push({ src, hash, masked, tokens });
    }
  }

  if (missing.length > 0) {
    const chunks = makeChunks(missing);
    for (const chunk of chunks) {
      const translatedList = await translateBatchArray(
        gtCode,
        chunk.map((c) => c.masked)
      );
      chunk.forEach((item, idx) => {
        const finalText = restoreText(translatedList[idx], item.tokens) || item.src;
        results[item.src] = finalText;
        cacheForLang[item.src] = { h: item.hash, v: finalText };
      });
      await sleep(180);
    }
  }

  return results;
}

async function runPool(items, worker, concurrency = 5) {
  let idx = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const myIdx = idx++;
      await worker(items[myIdx], myIdx);
    }
  });
  await Promise.all(runners);
}

function hasValidPlaceholders(srcTpl, translatedTpl) {
  if (!translatedTpl || typeof translatedTpl !== 'string') return false;
  const expected = srcTpl.match(/\{v\d+\}/g) || [];
  return expected.every((tok) => translatedTpl.includes(tok));
}

async function main() {
  const idLocale = JSON.parse(fs.readFileSync(ID_LOCALE_PATH, 'utf8'));
  const enLocale = JSON.parse(fs.readFileSync(EN_LOCALE_PATH, 'utf8'));
  fs.mkdirSync(PUBLIC_LOCALES_DIR, { recursive: true });

  const files = walkSrc(SRC_DIR);
  const { phrases: extractedPhrases, templates: extractedTemplates } = extractUiPhrases(files);

  const masterSet = new Set([...extractedPhrases, ...extractedTemplates]);
  Object.values(idLocale.ui || {}).forEach((v) => {
    if (typeof v === 'string' && v.trim()) masterSet.add(v);
  });
  (idLocale.faq || []).forEach((item) => {
    if (item?.q) masterSet.add(item.q);
    if (item?.a) masterSet.add(item.a);
  });
  const masterStrings = [...masterSet];
  console.log(`Master ID phrases: ${extractedPhrases.length} static + ${extractedTemplates.length} templates (from ${files.length} files)`);

  let cache = {};
  if (fs.existsSync(CACHE_PATH)) {
    try {
      cache = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8')) || {};
    } catch {
      cache = {};
    }
  }

  let writingCache = false;
  const saveCacheSafe = () => {
    if (writingCache) return;
    writingCache = true;
    try {
      fs.writeFileSync(CACHE_PATH, `${JSON.stringify(cache)}\n`, 'utf8');
    } finally {
      writingCache = false;
    }
  };

  // Seed cache.en from already-translated en.json + CURATED_EN_OVERRIDES before hitting API
  cache.en = cache.en || {};
  for (const [k, v] of Object.entries(CURATED_EN_OVERRIDES)) {
    const hash = crypto.createHash('sha256').update(k).digest('hex').slice(0, 16);
    cache.en[k] = { h: hash, v };
  }
  for (const [k, v] of Object.entries({ ...(enLocale.phrases || {}), ...(enLocale.templates || {}) })) {
    if (k && typeof v === 'string' && v.length > 0 && !cache.en[k]) {
      const hash = crypto.createHash('sha256').update(k).digest('hex').slice(0, 16);
      cache.en[k] = { h: hash, v };
    }
  }
  for (const [uiKey, idVal] of Object.entries(idLocale.ui || {})) {
    const enVal = enLocale.ui?.[uiKey];
    if (idVal && typeof enVal === 'string' && enVal.length > 0 && !cache.en[idVal]) {
      const hash = crypto.createHash('sha256').update(idVal).digest('hex').slice(0, 16);
      cache.en[idVal] = { h: hash, v: enVal };
    }
  }
  (idLocale.faq || []).forEach((item, idx) => {
    const enItem = enLocale.faq?.[idx];
    if (item?.q && enItem?.q && !cache.en[item.q]) {
      cache.en[item.q] = { h: crypto.createHash('sha256').update(item.q).digest('hex').slice(0, 16), v: enItem.q };
    }
    if (item?.a && enItem?.a && !cache.en[item.a]) {
      cache.en[item.a] = { h: crypto.createHash('sha256').update(item.a).digest('hex').slice(0, 16), v: enItem.a };
    }
  });

  // 1. Sync English phrases & templates (keep hand-crafted ui + faq in src/locales/en.json)
  const enMap = await translateAllStrings('en', masterStrings, cache.en);
  for (const [k, v] of Object.entries(CURATED_EN_OVERRIDES)) {
    enMap[k] = v;
    const hash = crypto.createHash('sha256').update(k).digest('hex').slice(0, 16);
    cache.en[k] = { h: hash, v };
  }

  const enPhrases = {};
  for (const s of extractedPhrases) {
    if (enMap[s] && enMap[s] !== s) enPhrases[s] = enMap[s];
  }
  const enTemplates = {};
  for (const tpl of extractedTemplates) {
    if (enMap[tpl] && enMap[tpl] !== tpl && hasValidPlaceholders(tpl, enMap[tpl])) {
      enTemplates[tpl] = enMap[tpl];
    }
  }
  const updatedEn = {
    ...enLocale,
    meta: WORLD_LANGUAGES.find((l) => l.code === 'EN'),
    phrases: enPhrases,
    templates: enTemplates,
  };
  fs.writeFileSync(EN_LOCALE_PATH, `${JSON.stringify(updatedEn, null, 2)}\n`, 'utf8');
  const coreModuleSrc = `// Auto-generated by tools/sync-locales.mjs from id.json & en.json\nexport const ID_LOCALE = ${JSON.stringify(idLocale, null, 2)};\n\nexport const EN_LOCALE = ${JSON.stringify(updatedEn, null, 2)};\n`;
  fs.writeFileSync(CORE_LOCALES_JS_PATH, coreModuleSrc, 'utf8');
  saveCacheSafe();
  console.log(`Synced src/locales/en.json (${Object.keys(enPhrases).length} phrases, ${Object.keys(enTemplates).length} templates)`);

  // 2. Sync all non-ID/EN languages into public/locales/<code>.json
  const targetLangs = WORLD_LANGUAGES.filter((l) => l.code !== 'ID' && l.code !== 'EN');
  const idUiKeys = Object.keys(idLocale.ui || {});
  const enPhraseKeys = Object.keys(enPhrases);
  const enTemplateKeys = Object.keys(enTemplates);
  let doneCount = 0;

  await runPool(targetLangs, async (meta) => {
    const outPath = path.join(PUBLIC_LOCALES_DIR, `${meta.code.toLowerCase()}.json`);
    cache[meta.gtCode] = cache[meta.gtCode] || {};

    if (fs.existsSync(outPath)) {
      try {
        const rawText = fs.readFileSync(outPath, 'utf8');
        const hasUnrestoredTok = /_{2,}(?:TOK|ТОК|टोक|ต็อก)\d+_{2,}/i.test(rawText);
        const existing = JSON.parse(rawText);
        for (const [k, v] of Object.entries({ ...(existing?.phrases || {}), ...(existing?.templates || {}) })) {
          if (k && typeof v === 'string' && v.length > 0 && !cache[meta.gtCode][k]) {
            const hash = crypto.createHash('sha256').update(k).digest('hex').slice(0, 16);
            cache[meta.gtCode][k] = { h: hash, v };
          }
        }
        const hasAllUi = idUiKeys.every((k) => typeof existing?.ui?.[k] === 'string' && existing.ui[k].length > 0);
        const hasAllFaq = Array.isArray(existing?.faq) && existing.faq.length === (idLocale.faq || []).length;
        const hasAllEnPhrases = enPhraseKeys.every((k) => typeof existing?.phrases?.[k] === 'string' && existing.phrases[k].length > 0);
        const hasAllEnTpls = enTemplateKeys.every((k) => typeof existing?.templates?.[k] === 'string' && existing.templates[k].length > 0);
        if (!hasUnrestoredTok && hasAllUi && hasAllFaq && hasAllEnPhrases && hasAllEnTpls) {
          doneCount++;
          if (doneCount % 10 === 0 || doneCount === targetLangs.length) {
            console.log(`Generated/verified ${doneCount}/${targetLangs.length} locale bundles`);
          }
          return;
        }
      } catch {
        // Re-generate invalid or partial bundle
      }
    }

    const tMap = await translateAllStrings(meta.gtCode, masterStrings, cache[meta.gtCode]);

    const ui = {};
    for (const [k, idVal] of Object.entries(idLocale.ui || {})) {
      ui[k] = tMap[idVal] || enLocale.ui?.[k] || idVal;
    }

    const faq = (idLocale.faq || []).map((item, i) => ({
      q: tMap[item.q] || enLocale.faq?.[i]?.q || item.q,
      a: tMap[item.a] || enLocale.faq?.[i]?.a || item.a,
    }));

    const phrases = {};
    for (const s of extractedPhrases) {
      const translated = tMap[s];
      if (translated && translated !== s) {
        phrases[s] = translated;
        const enStr = enPhrases[s];
        if (enStr && enStr !== translated && !phrases[enStr]) {
          phrases[enStr] = translated;
        }
      }
    }
    for (const [k, idVal] of Object.entries(idLocale.ui || {})) {
      const enVal = enLocale.ui?.[k];
      const translated = tMap[idVal];
      if (enVal && translated && enVal !== translated && !phrases[enVal]) {
        phrases[enVal] = translated;
      }
    }

    const templates = {};
    for (const tpl of extractedTemplates) {
      const translated = tMap[tpl];
      if (translated && translated !== tpl && hasValidPlaceholders(tpl, translated)) {
        templates[tpl] = translated;
        const enTpl = enTemplates[tpl];
        if (enTpl && enTpl !== translated && hasValidPlaceholders(enTpl, translated) && !templates[enTpl]) {
          templates[enTpl] = translated;
        }
      }
    }

    const outObj = {
      meta: {
        code: meta.code,
        name: meta.name,
        nativeName: meta.nativeName,
        locale: meta.locale,
        rtl: meta.rtl,
      },
      ui,
      faq,
      phrases,
      templates,
    };

    fs.writeFileSync(outPath, `${JSON.stringify(outObj, null, 2)}\n`, 'utf8');
    doneCount++;
    if (doneCount % 15 === 0) saveCacheSafe();
    if (doneCount % 10 === 0 || doneCount === targetLangs.length) {
      console.log(`Generated/verified ${doneCount}/${targetLangs.length} locale bundles`);
    }
  }, 5);

  saveCacheSafe();
  console.log('Done! Locales cache saved to tools/.locales-cache.json');
}

main().catch((err) => {
  console.error('sync-locales failed:', err);
  process.exit(1);
});
