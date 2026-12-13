import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WORLD_LANGUAGES,
  normalizeLangCode,
  resolveBcp47Locale,
  buildLangObject,
  translateRawString,
} from './i18n.js';
import { formatNumber, parseFormattedNumber } from './numberFormat.js';
import { formatTarget } from '../data/constants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const idLocale = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'locales', 'id.json'), 'utf8'));
const enLocale = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'locales', 'en.json'), 'utf8'));

const LEGACY_KEYS = [
  'workout', 'calendar', 'progress', 'cancel', 'settings', 'theme', 'lang',
  'sound', 'timer', 'manageLib', 'help', 'workoutDate', 'warmup', 'cooldown',
  'emptyProg', 'addExtra', 'done', 'set', 'addSet', 'updateWorkout',
  'finishWorkout', 'editMode', 'dragHint', 'save', 'addEx', 'newProg',
  'progTitle', 'week', 'month', 'year', 'progDesc', 'progExercise',
  'progMuscle', 'customEx', 'searchLib', 'ytLink',
];

// 1. 65+ unique uppercase languages with valid Intl locales
assert.ok(WORLD_LANGUAGES.length >= 65, `Expected >= 65 languages, got ${WORLD_LANGUAGES.length}`);
const seenCodes = new Set();
for (const entry of WORLD_LANGUAGES) {
  assert.equal(entry.code, entry.code.toUpperCase(), `Code must be uppercase: ${entry.code}`);
  assert.ok(!seenCodes.has(entry.code), `Duplicate code: ${entry.code}`);
  seenCodes.add(entry.code);
  const fmt = new Intl.NumberFormat(entry.locale);
  assert.equal(typeof fmt.format(1234.5), 'string');
}

// 2. id.json & en.json share exact UI keys (including all 36 legacy App.jsx keys) & FAQ count
const idKeys = Object.keys(idLocale.ui).sort();
const enKeys = Object.keys(enLocale.ui).sort();
assert.deepEqual(enKeys, idKeys, 'id.json and en.json UI keys must match');
for (const k of LEGACY_KEYS) {
  assert.ok(idKeys.includes(k), `Missing legacy key in id.json: ${k}`);
}
assert.equal(idLocale.faq.length, 13);
assert.equal(enLocale.faq.length, 13);

// 3. Every non-ID/EN language has a generated valid bundle in public/locales/<code>.json
const nonCore = WORLD_LANGUAGES.filter((l) => l.code !== 'ID' && l.code !== 'EN');
for (const meta of nonCore) {
  const filePath = path.join(ROOT, 'public', 'locales', `${meta.code.toLowerCase()}.json`);
  assert.ok(fs.existsSync(filePath), `Missing locale file: ${filePath}`);
  const rawBundle = fs.readFileSync(filePath, 'utf8');
  assert.ok(!/_{2,}(?:TOK|ТОК|टोक|ต็อก)\d+_{2,}/i.test(rawBundle), `Unrestored TOK token in ${meta.code}`);
  const bundle = JSON.parse(rawBundle);
  assert.deepEqual(Object.keys(bundle.ui || {}).sort(), idKeys, `UI keys mismatch in ${meta.code}`);
  assert.equal(bundle.faq?.length, 13, `FAQ count mismatch in ${meta.code}`);
  assert.ok(Object.keys(bundle.phrases || {}).length > 500, `Expected >500 phrases in ${meta.code}`);
  assert.ok(Object.keys(bundle.templates || {}).length > 80, `Expected >80 templates in ${meta.code}`);
}

// 4. buildLangObject normalization, interpolation, and fallback
assert.equal(normalizeLangCode('ja'), 'JA');
assert.equal(normalizeLangCode('unknown_lang'), 'ID');
assert.equal(resolveBcp47Locale('JA'), 'ja-JP');

const langEn = buildLangObject('EN', enLocale);
assert.equal(langEn.id, 'EN');
assert.equal(langEn.languageName, 'English');
assert.equal(langEn.tr('yearLabel', 'Tahun {year}', { year: 2026 }), 'Year 2026');
assert.equal(langEn.tr('missingKey', 'Fallback {x}', { x: 9 }), 'Fallback 9');

// 4b. Static & dynamic template translation in EN (screenshotted regressions)
const trEn = (s) => translateRawString(s, langEn.phrases, langEn.templates, false);
assert.equal(trEn('LANJUTKAN LATIHAN'), 'RESUME WORKOUT');
assert.equal(trEn('* Berdasarkan estimasi 10RM.'), '* Based on estimated 10RM.');
assert.equal(trEn('Semalam'), 'Last Night');
assert.equal(trEn('Saat ini · Rata-rata 51'), 'Current · Avg 51');
assert.equal(trEn('Butuh Perhatian'), 'Needs Attention');
assert.equal(
  trEn('Terbantu Kopi madu (+6 poin), namun cadangan tidur tetap perlu dijaga.'),
  'Boosted by Kopi madu (+6 pts), but keep watching your sleep reserve.'
);
assert.equal(trEn('4j 48m'), '4h 48m');
assert.equal(trEn('7 jam'), '7 hrs');
assert.equal(trEn('Sekarang'), 'Now');
assert.equal(trEn('Saat Ini'), 'Current');
assert.equal(trEn('Harian'), 'Daily');
assert.equal(trEn('Per Jam'), 'Hourly');

// 4c. Non-ID/EN language (JA) translates ID + bridged EN + formatTarget
const jaLocale = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'locales', 'ja.json'), 'utf8'));
const langJa = buildLangObject('JA', jaLocale);
const trJa = (s) => translateRawString(s, langJa.phrases, langJa.templates, false);
const jaNow = trJa('Sekarang');
assert.ok(jaNow && jaNow !== 'Sekarang' && jaNow !== 'Now', `Expected Japanese for Sekarang, got: ${jaNow}`);
const jaCurAvg = trJa('Saat ini · Rata-rata 51');
assert.ok(jaCurAvg && jaCurAvg.includes('51') && jaCurAvg !== 'Saat ini · Rata-rata 51', `Expected Japanese avg 51, got: ${jaCurAvg}`);
const jaBodyFat = trJa('Body Fat');
assert.ok(jaBodyFat && jaBodyFat !== 'Body Fat' && jaBodyFat !== 'Kadar Lemak', `Expected bridged Japanese for Body Fat, got: ${jaBodyFat}`);
assert.equal(formatTarget('Dada Atas', 'JA'), 'Upper Chest');

// 5. Locale-aware number formatting & parsing round-trip
assert.equal(formatNumber(1234.5, 'ID'), '1.234,5');
assert.equal(formatNumber(1234.5, 'EN'), '1,234.5');
assert.equal(formatNumber(1234.5, 'JA'), '1,234.5');
assert.equal(formatNumber(1234.5, 'DE'), '1.234,5');
assert.equal(parseFormattedNumber('1.234,5', 'ID'), '1234.5');
assert.equal(parseFormattedNumber('1,234.5', 'EN'), '1234.5');
assert.equal(parseFormattedNumber('1.234,5', 'DE'), '1234.5');

console.log(`i18n tests passed (${WORLD_LANGUAGES.length} languages, ${idKeys.length} UI keys)!`);
