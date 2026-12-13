import { useEffect, useMemo, useState } from 'react';
import { ID_LOCALE as idLocale, EN_LOCALE as enLocale } from '../locales/core.js';

export const WORLD_LANGUAGES = [
  { code: 'ID', gtCode: 'id', name: 'Indonesian', nativeName: 'Bahasa Indonesia', locale: 'id-ID', rtl: false },
  { code: 'EN', gtCode: 'en', name: 'English', nativeName: 'English', locale: 'en-US', rtl: false },
  { code: 'AR', gtCode: 'ar', name: 'Arabic', nativeName: 'العربية', locale: 'ar-SA', rtl: true },
  { code: 'AF', gtCode: 'af', name: 'Afrikaans', nativeName: 'Afrikaans', locale: 'af-ZA', rtl: false },
  { code: 'SQ', gtCode: 'sq', name: 'Albanian', nativeName: 'Shqip', locale: 'sq-AL', rtl: false },
  { code: 'AM', gtCode: 'am', name: 'Amharic', nativeName: 'አማርኛ', locale: 'am-ET', rtl: false },
  { code: 'HY', gtCode: 'hy', name: 'Armenian', nativeName: 'Հայերեն', locale: 'hy-AM', rtl: false },
  { code: 'AZ', gtCode: 'az', name: 'Azerbaijani', nativeName: 'Azərbaycan dili', locale: 'az-AZ', rtl: false },
  { code: 'EU', gtCode: 'eu', name: 'Basque', nativeName: 'Euskara', locale: 'eu-ES', rtl: false },
  { code: 'BE', gtCode: 'be', name: 'Belarusian', nativeName: 'Беларуская', locale: 'be-BY', rtl: false },
  { code: 'BN', gtCode: 'bn', name: 'Bengali', nativeName: 'বাংলা', locale: 'bn-BD', rtl: false },
  { code: 'BS', gtCode: 'bs', name: 'Bosnian', nativeName: 'Bosanski', locale: 'bs-BA', rtl: false },
  { code: 'BG', gtCode: 'bg', name: 'Bulgarian', nativeName: 'Български', locale: 'bg-BG', rtl: false },
  { code: 'CA', gtCode: 'ca', name: 'Catalan', nativeName: 'Català', locale: 'ca-ES', rtl: false },
  { code: 'ZH-CN', gtCode: 'zh-CN', name: 'Chinese (Simplified)', nativeName: '简体中文', locale: 'zh-CN', rtl: false },
  { code: 'ZH-TW', gtCode: 'zh-TW', name: 'Chinese (Traditional)', nativeName: '繁體中文', locale: 'zh-TW', rtl: false },
  { code: 'HR', gtCode: 'hr', name: 'Croatian', nativeName: 'Hrvatski', locale: 'hr-HR', rtl: false },
  { code: 'CS', gtCode: 'cs', name: 'Czech', nativeName: 'Čeština', locale: 'cs-CZ', rtl: false },
  { code: 'DA', gtCode: 'da', name: 'Danish', nativeName: 'Dansk', locale: 'da-DK', rtl: false },
  { code: 'NL', gtCode: 'nl', name: 'Dutch', nativeName: 'Nederlands', locale: 'nl-NL', rtl: false },
  { code: 'ET', gtCode: 'et', name: 'Estonian', nativeName: 'Eesti', locale: 'et-EE', rtl: false },
  { code: 'FIL', gtCode: 'tl', name: 'Filipino', nativeName: 'Filipino', locale: 'fil-PH', rtl: false },
  { code: 'FI', gtCode: 'fi', name: 'Finnish', nativeName: 'Suomi', locale: 'fi-FI', rtl: false },
  { code: 'FR', gtCode: 'fr', name: 'French', nativeName: 'Français', locale: 'fr-FR', rtl: false },
  { code: 'GL', gtCode: 'gl', name: 'Galician', nativeName: 'Galego', locale: 'gl-ES', rtl: false },
  { code: 'KA', gtCode: 'ka', name: 'Georgian', nativeName: 'ქართული', locale: 'ka-GE', rtl: false },
  { code: 'DE', gtCode: 'de', name: 'German', nativeName: 'Deutsch', locale: 'de-DE', rtl: false },
  { code: 'EL', gtCode: 'el', name: 'Greek', nativeName: 'Ελληνικά', locale: 'el-GR', rtl: false },
  { code: 'GU', gtCode: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી', locale: 'gu-IN', rtl: false },
  { code: 'HE', gtCode: 'iw', name: 'Hebrew', nativeName: 'עברית', locale: 'he-IL', rtl: true },
  { code: 'HI', gtCode: 'hi', name: 'Hindi', nativeName: 'हिन्दी', locale: 'hi-IN', rtl: false },
  { code: 'HU', gtCode: 'hu', name: 'Hungarian', nativeName: 'Magyar', locale: 'hu-HU', rtl: false },
  { code: 'IS', gtCode: 'is', name: 'Icelandic', nativeName: 'Íslenska', locale: 'is-IS', rtl: false },
  { code: 'IG', gtCode: 'ig', name: 'Igbo', nativeName: 'Igbo', locale: 'ig-NG', rtl: false },
  { code: 'GA', gtCode: 'ga', name: 'Irish', nativeName: 'Gaeilge', locale: 'ga-IE', rtl: false },
  { code: 'IT', gtCode: 'it', name: 'Italian', nativeName: 'Italiano', locale: 'it-IT', rtl: false },
  { code: 'JA', gtCode: 'ja', name: 'Japanese', nativeName: '日本語', locale: 'ja-JP', rtl: false },
  { code: 'JV', gtCode: 'jw', name: 'Javanese', nativeName: 'Basa Jawa', locale: 'jv-ID', rtl: false },
  { code: 'KN', gtCode: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ', locale: 'kn-IN', rtl: false },
  { code: 'KK', gtCode: 'kk', name: 'Kazakh', nativeName: 'Қазақша', locale: 'kk-KZ', rtl: false },
  { code: 'KM', gtCode: 'km', name: 'Khmer', nativeName: 'ភាសាខ្មែរ', locale: 'km-KH', rtl: false },
  { code: 'KO', gtCode: 'ko', name: 'Korean', nativeName: '한국어', locale: 'ko-KR', rtl: false },
  { code: 'LO', gtCode: 'lo', name: 'Lao', nativeName: 'ລາວ', locale: 'lo-LA', rtl: false },
  { code: 'LV', gtCode: 'lv', name: 'Latvian', nativeName: 'Latviešu', locale: 'lv-LV', rtl: false },
  { code: 'LT', gtCode: 'lt', name: 'Lithuanian', nativeName: 'Lietuvių', locale: 'lt-LT', rtl: false },
  { code: 'MK', gtCode: 'mk', name: 'Macedonian', nativeName: 'Македонски', locale: 'mk-MK', rtl: false },
  { code: 'MS', gtCode: 'ms', name: 'Malay', nativeName: 'Bahasa Melayu', locale: 'ms-MY', rtl: false },
  { code: 'ML', gtCode: 'ml', name: 'Malayalam', nativeName: 'മലയാളം', locale: 'ml-IN', rtl: false },
  { code: 'MR', gtCode: 'mr', name: 'Marathi', nativeName: 'मराठी', locale: 'mr-IN', rtl: false },
  { code: 'MN', gtCode: 'mn', name: 'Mongolian', nativeName: 'Монгол', locale: 'mn-MN', rtl: false },
  { code: 'MY', gtCode: 'my', name: 'Myanmar (Burmese)', nativeName: 'မြန်မာဘာသာ', locale: 'my-MM', rtl: false },
  { code: 'NE', gtCode: 'ne', name: 'Nepali', nativeName: 'नेपाली', locale: 'ne-NP', rtl: false },
  { code: 'NO', gtCode: 'no', name: 'Norwegian', nativeName: 'Norsk', locale: 'nb-NO', rtl: false },
  { code: 'FA', gtCode: 'fa', name: 'Persian', nativeName: 'فارسی', locale: 'fa-IR', rtl: true },
  { code: 'PL', gtCode: 'pl', name: 'Polish', nativeName: 'Polski', locale: 'pl-PL', rtl: false },
  { code: 'PT', gtCode: 'pt', name: 'Portuguese', nativeName: 'Português', locale: 'pt-BR', rtl: false },
  { code: 'PA', gtCode: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ', locale: 'pa-IN', rtl: false },
  { code: 'RO', gtCode: 'ro', name: 'Romanian', nativeName: 'Română', locale: 'ro-RO', rtl: false },
  { code: 'RU', gtCode: 'ru', name: 'Russian', nativeName: 'Русский', locale: 'ru-RU', rtl: false },
  { code: 'SR', gtCode: 'sr', name: 'Serbian', nativeName: 'Српски', locale: 'sr-RS', rtl: false },
  { code: 'SI', gtCode: 'si', name: 'Sinhala', nativeName: 'සිංහල', locale: 'si-LK', rtl: false },
  { code: 'SK', gtCode: 'sk', name: 'Slovak', nativeName: 'Slovenčina', locale: 'sk-SK', rtl: false },
  { code: 'SL', gtCode: 'sl', name: 'Slovenian', nativeName: 'Slovenščina', locale: 'sl-SI', rtl: false },
  { code: 'ES', gtCode: 'es', name: 'Spanish', nativeName: 'Español', locale: 'es-ES', rtl: false },
  { code: 'SU', gtCode: 'su', name: 'Sundanese', nativeName: 'Basa Sunda', locale: 'su-ID', rtl: false },
  { code: 'SW', gtCode: 'sw', name: 'Swahili', nativeName: 'Kiswahili', locale: 'sw-KE', rtl: false },
  { code: 'SV', gtCode: 'sv', name: 'Swedish', nativeName: 'Svenska', locale: 'sv-SE', rtl: false },
  { code: 'TA', gtCode: 'ta', name: 'Tamil', nativeName: 'தமிழ்', locale: 'ta-IN', rtl: false },
  { code: 'TE', gtCode: 'te', name: 'Telugu', nativeName: 'తెలుగు', locale: 'te-IN', rtl: false },
  { code: 'TH', gtCode: 'th', name: 'Thai', nativeName: 'ไทย', locale: 'th-TH', rtl: false },
  { code: 'TR', gtCode: 'tr', name: 'Turkish', nativeName: 'Türkçe', locale: 'tr-TR', rtl: false },
  { code: 'UK', gtCode: 'uk', name: 'Ukrainian', nativeName: 'Українська', locale: 'uk-UA', rtl: false },
  { code: 'UR', gtCode: 'ur', name: 'Urdu', nativeName: 'اردو', locale: 'ur-PK', rtl: true },
  { code: 'UZ', gtCode: 'uz', name: 'Uzbek', nativeName: "O'zbekcha", locale: 'uz-UZ', rtl: false },
  { code: 'VI', gtCode: 'vi', name: 'Vietnamese', nativeName: 'Tiếng Việt', locale: 'vi-VN', rtl: false },
  { code: 'CY', gtCode: 'cy', name: 'Welsh', nativeName: 'Cymraeg', locale: 'cy-GB', rtl: false },
  { code: 'YO', gtCode: 'yo', name: 'Yoruba', nativeName: 'Yorùbá', locale: 'yo-NG', rtl: false },
  { code: 'ZU', gtCode: 'zu', name: 'Zulu', nativeName: 'isiZulu', locale: 'zu-ZA', rtl: false },
];

const LANG_INDEX = new Map(WORLD_LANGUAGES.map((item) => [item.code, item]));
const LOCALE_CACHE_PREFIX = 'logym_i18n_v1_';
const memoryBundleCache = new Map([
  ['ID', idLocale],
  ['EN', enLocale],
]);
const pendingLoads = new Map();

export function normalizeLangCode(code) {
  const upper = String(code || 'ID').trim().toUpperCase();
  if (LANG_INDEX.has(upper)) return upper;
  return 'ID';
}

export function getLanguageMeta(code) {
  return LANG_INDEX.get(normalizeLangCode(code)) || WORLD_LANGUAGES[0];
}

export function resolveBcp47Locale(code) {
  return getLanguageMeta(code).locale;
}

export function usesCommaDecimal(code) {
  const norm = normalizeLangCode(code);
  if (norm === 'ID') return true;
  if (norm === 'EN') return false;
  try {
    return new Intl.NumberFormat(resolveBcp47Locale(norm)).format(1.1).includes(',');
  } catch {
    return false;
  }
}

function readCachedBundleFromStorage(code) {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${LOCALE_CACHE_PREFIX}${code.toLowerCase()}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && parsed.ui ? parsed : null;
  } catch {
    return null;
  }
}

function getCachedBundleSync(code) {
  const norm = normalizeLangCode(code);
  if (memoryBundleCache.has(norm)) return memoryBundleCache.get(norm);
  const stored = readCachedBundleFromStorage(norm);
  if (stored) {
    memoryBundleCache.set(norm, stored);
    return stored;
  }
  return norm === 'ID' ? idLocale : enLocale;
}

export async function loadLocaleBundle(code) {
  const norm = normalizeLangCode(code);
  if (norm === 'ID') return idLocale;
  if (norm === 'EN') return enLocale;
  if (memoryBundleCache.has(norm)) return memoryBundleCache.get(norm);

  const stored = readCachedBundleFromStorage(norm);
  if (stored) {
    memoryBundleCache.set(norm, stored);
    return stored;
  }

  if (pendingLoads.has(norm)) return pendingLoads.get(norm);

  const req = (async () => {
    try {
      const res = await fetch(`/locales/${norm.toLowerCase()}.json`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json && typeof json === 'object' && json.ui) {
        memoryBundleCache.set(norm, json);
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(`${LOCALE_CACHE_PREFIX}${norm.toLowerCase()}`, JSON.stringify(json));
          }
        } catch {
          // Abaikan quota localStorage — cache memori tetap aktif di sesi ini.
        }
        return json;
      }
    } catch {
      // Fallback ke bahasa Inggris agar UI tetap terbaca bila offline tanpa cache lokal.
    }
    return enLocale;
  })();

  pendingLoads.set(norm, req);
  try {
    return await req;
  } finally {
    pendingLoads.delete(norm);
  }
}

function interpolateVars(template, vars) {
  if (!vars || typeof template !== 'string') return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => (
    vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : match
  ));
}

const lowerPhraseCache = new WeakMap();
const compiledTplCache = new WeakMap();
const tplResultMemoCache = new WeakMap();

const NUMERIC_UNIT_TPL_RE = /^\{v0\}(?:j\s+\{v1\}m|\s+(?:jam\s+\{v1\}\s+(?:menit|mnt)|jam|Jam|menit|Menit|detik|Detik|mnt|dtk|hari|minggu|bulan|sesi|latihan|program|tanggal|Ton|Rutinitas|Latihan|Jenis Alat|Alat Tersedia|bahasa tersedia|mnt lalu|jam lalu|hari lalu|hr lalu|bln lalu))$/;

function getLowerPhraseMap(phrasesMap) {
  if (!phrasesMap || typeof phrasesMap !== 'object') return new Map();
  let cached = lowerPhraseCache.get(phrasesMap);
  if (cached) return cached;
  cached = new Map();
  for (const [k, v] of Object.entries(phrasesMap)) {
    if (!k || typeof v !== 'string') continue;
    const lk = k.toLowerCase();
    if (!cached.has(lk)) cached.set(lk, v);
  }
  lowerPhraseCache.set(phrasesMap, cached);
  return cached;
}

function escapeRegexLiteral(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getCompiledTemplates(templatesMap) {
  if (!templatesMap || typeof templatesMap !== 'object') return [];
  let cached = compiledTplCache.get(templatesMap);
  if (cached) return cached;

  const entries = Object.entries(templatesMap)
    .filter(([src, dst]) => typeof src === 'string' && typeof dst === 'string' && src.includes('{v0}') && src !== dst)
    .sort((a, b) => {
      const aStatic = a[0].replace(/\{v\d+\}/g, '').length;
      const bStatic = b[0].replace(/\{v\d+\}/g, '').length;
      return bStatic - aStatic || b[0].length - a[0].length;
    });

  cached = [];
  for (const [src, dst] of entries) {
    const tokenRe = /\{v(\d+)\}/g;
    const parts = [];
    const argOrder = [];
    let lastIdx = 0;
    let m;
    while ((m = tokenRe.exec(src)) !== null) {
      parts.push(src.slice(lastIdx, m.index));
      argOrder.push(Number(m[1]));
      lastIdx = m.index + m[0].length;
    }
    parts.push(src.slice(lastIdx));
    if (argOrder.length === 0) continue;

    let mustInclude = '';
    for (const p of parts) {
      if (p.length > mustInclude.length) mustInclude = p;
    }
    const trimmedMust = mustInclude.trim();
    if (trimmedMust.length < 1 && !NUMERIC_UNIT_TPL_RE.test(src)) continue;

    const isNumericOnly = NUMERIC_UNIT_TPL_RE.test(src);
    let pattern = '^';
    for (let i = 0; i < argOrder.length; i++) {
      pattern += escapeRegexLiteral(parts[i]);
      const isTrailing = i === argOrder.length - 1 && parts[i + 1] === '';
      if (isNumericOnly) {
        pattern += '([+-]?\\d[\\d.,]*)';
      } else if (isTrailing) {
        pattern += '(.+)';
      } else {
        pattern += '(.+?)';
      }
    }
    pattern += `${escapeRegexLiteral(parts[argOrder.length])}$`;

    try {
      cached.push({
        regex: new RegExp(pattern),
        argOrder,
        dst,
        mustInclude: trimmedMust,
      });
    } catch {
      // Abaikan template yang regex-nya tidak valid.
    }
  }

  compiledTplCache.set(templatesMap, cached);
  return cached;
}

export function buildLangObject(code, bundle) {
  const normCode = normalizeLangCode(code);
  const meta = getLanguageMeta(normCode);
  const fallbackUi = normCode === 'ID' ? idLocale.ui : enLocale.ui;
  const activeUi = {
    ...idLocale.ui,
    ...fallbackUi,
    ...(bundle?.ui || {}),
  };
  const phrases = normCode === 'ID'
    ? {}
    : { ...(enLocale.phrases || {}), ...(bundle?.phrases || {}) };
  const templates = normCode === 'ID'
    ? {}
    : { ...(enLocale.templates || {}), ...(bundle?.templates || {}) };
  const faqItems = Array.isArray(bundle?.faq) && bundle.faq.length > 0
    ? bundle.faq
    : (normCode === 'ID' ? idLocale.faq : enLocale.faq);

  const tr = (key, fallback, vars) => {
    let raw = key && activeUi[key] !== undefined ? activeUi[key] : undefined;
    if (raw === undefined && fallback !== undefined) {
      raw = normCode === 'ID' ? fallback : translateRawString(fallback, phrases, templates, false);
    }
    if (raw === undefined) raw = '';
    return interpolateVars(raw, vars);
  };

  return {
    ...activeUi,
    id: normCode,
    code: normCode,
    locale: meta.locale,
    languageName: meta.name,
    nativeName: meta.nativeName,
    rtl: Boolean(meta.rtl),
    faqItems,
    phrases,
    templates,
    tr,
  };
}

export function useI18n(languageCode) {
  const norm = normalizeLangCode(languageCode);
  const [loadedBundle, setLoadedBundle] = useState(() => getCachedBundleSync(norm));

  useEffect(() => {
    let cancelled = false;
    setLoadedBundle(getCachedBundleSync(norm));
    if (norm === 'ID' || norm === 'EN') return undefined;

    loadLocaleBundle(norm).then((bundle) => {
      if (!cancelled && bundle) {
        setLoadedBundle(bundle);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [norm]);

  return useMemo(() => buildLangObject(norm, loadedBundle), [norm, loadedBundle]);
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'CODE', 'PRE']);
const TRANSLATED_ATTRS = ['placeholder', 'title', 'aria-label'];
const origTextMap = new WeakMap();
const lastAppliedTextMap = new WeakMap();
const origAttrMap = new WeakMap();
const lastAppliedAttrMap = new WeakMap();

function shouldSkipElement(el) {
  let cur = el;
  while (cur && cur.nodeType === 1) {
    if (SKIP_TAGS.has(cur.tagName)) return true;
    if (cur.hasAttribute('data-no-i18n')) return true;
    cur = cur.parentElement;
  }
  return false;
}

export function translateRawString(raw, phrasesMap, templatesMap = {}, isId = false) {
  if (!raw || typeof raw !== 'string') return raw;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length < 2) return raw;
  if (isId) return raw;

  const pMap = phrasesMap || {};
  const exact = pMap[trimmed];
  let translated = exact && exact !== trimmed ? exact : null;

  const isAllUpper = !translated && trimmed.length >= 2 && /[A-Za-zÀ-ÿ]/.test(trimmed) && trimmed === trimmed.toUpperCase() && trimmed !== trimmed.toLowerCase();
  if (isAllUpper) {
    const lc = getLowerPhraseMap(pMap).get(trimmed.toLowerCase());
    if (lc && lc !== trimmed) translated = lc.toUpperCase();
  }

  if (!translated && templatesMap && typeof templatesMap === 'object') {
    let memo = tplResultMemoCache.get(templatesMap);
    if (!memo) {
      memo = new Map();
      tplResultMemoCache.set(templatesMap, memo);
    }
    if (memo.has(trimmed)) {
      const hit = memo.get(trimmed);
      if (hit && hit !== trimmed) translated = hit;
    } else {
      const compiled = getCompiledTemplates(templatesMap);
      let matchedResult = null;
      for (let i = 0; i < compiled.length; i++) {
        const tpl = compiled[i];
        if (tpl.mustInclude && !trimmed.includes(tpl.mustInclude)) continue;
        const m = tpl.regex.exec(trimmed);
        if (!m) continue;
        const args = {};
        for (let k = 0; k < tpl.argOrder.length; k++) {
          const cap = m[k + 1] ?? '';
          const capTrim = cap.trim();
          const sub = capTrim ? (pMap[capTrim] || getLowerPhraseMap(pMap).get(capTrim.toLowerCase())) : null;
          args[`v${tpl.argOrder[k]}`] = sub || cap;
        }
        matchedResult = tpl.dst.replace(/\{v(\d+)\}/g, (tok, idx) => (
          args[`v${idx}`] !== undefined ? args[`v${idx}`] : tok
        ));
        break;
      }
      if (memo.size > 2500) memo.clear();
      memo.set(trimmed, matchedResult || '');
      if (matchedResult && matchedResult !== trimmed) translated = matchedResult;
    }
  }

  if (!translated && trimmed.length >= 2) {
    const lc = getLowerPhraseMap(pMap).get(trimmed.toLowerCase());
    if (lc && lc !== trimmed) translated = lc;
  }

  if (!translated || translated === trimmed) return raw;
  const startIdx = raw.indexOf(trimmed);
  const leading = raw.slice(0, startIdx);
  const trailing = raw.slice(startIdx + trimmed.length);
  return `${leading}${translated}${trailing}`;
}

export function useDomPhraseTranslator(languageCode, phrasesMap, templatesMap) {
  const norm = normalizeLangCode(languageCode);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    document.documentElement.lang = resolveBcp47Locale(norm);
    const root = document.body || document.getElementById('root');
    if (!root) return undefined;

    const isId = norm === 'ID';
    const map = isId ? {} : (phrasesMap || {});
    const tplMap = isId ? {} : (templatesMap || {});
    let rafId = null;
    let isApplying = false;

    const processNode = () => {
      if (isApplying) return;
      isApplying = true;
      try {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
        let node = walker.currentNode;
        while (node) {
          if (node.nodeType === 3) {
            const parent = node.parentElement;
            if (parent && !shouldSkipElement(parent)) {
              const current = node.nodeValue || '';
              const lastApplied = lastAppliedTextMap.get(node);
              let orig = origTextMap.get(node);
              if (orig === undefined || current !== lastApplied) {
                orig = current;
                origTextMap.set(node, orig);
              }
              const target = isId ? orig : translateRawString(orig, map, tplMap, false);
              if (current !== target) {
                lastAppliedTextMap.set(node, target);
                node.nodeValue = target;
              } else {
                lastAppliedTextMap.set(node, current);
              }
            }
          } else if (node.nodeType === 1 && !shouldSkipElement(node)) {
            let attrOrigs = origAttrMap.get(node);
            let attrApplied = lastAppliedAttrMap.get(node);
            for (const attr of TRANSLATED_ATTRS) {
              if (!node.hasAttribute(attr)) continue;
              const currentAttr = node.getAttribute(attr) || '';
              if (!attrOrigs) {
                attrOrigs = {};
                origAttrMap.set(node, attrOrigs);
              }
              if (!attrApplied) {
                attrApplied = {};
                lastAppliedAttrMap.set(node, attrApplied);
              }
              if (attrOrigs[attr] === undefined || currentAttr !== attrApplied[attr]) {
                attrOrigs[attr] = currentAttr;
              }
              const origVal = attrOrigs[attr];
              const targetVal = isId ? origVal : translateRawString(origVal, map, tplMap, false);
              if (currentAttr !== targetVal) {
                attrApplied[attr] = targetVal;
                node.setAttribute(attr, targetVal);
              } else {
                attrApplied[attr] = currentAttr;
              }
            }
          }
          node = walker.nextNode();
        }
      } finally {
        isApplying = false;
      }
    };

    const schedulePass = () => {
      if (isApplying || rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        processNode();
      });
    };

    processNode();

    const observer = new MutationObserver(() => {
      if (!isApplying) schedulePass();
    });
    observer.observe(root, {
      characterData: true,
      childList: true,
      subtree: true,
    });

    return () => {
      observer.disconnect();
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [norm, phrasesMap, templatesMap]);
}
