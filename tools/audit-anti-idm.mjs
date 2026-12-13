#!/usr/bin/env node
// ============================================================================
// LOGYM — Automated Zero-Download & Anti-IDM Audit (Static + Live HTTP)
// Memastikan 0 fitur download user & 0 pemicu intersepsi IDM.
// Jalankan: node tools/audit-anti-idm.mjs [--live=http://localhost:5174]
// ============================================================================
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const liveArg = process.argv.find((a) => a.startsWith('--live='));
const LIVE_BASE = liveArg ? liveArg.slice('--live='.length).replace(/\/$/, '') : 'http://localhost:5173';
const SKIP_LIVE = process.argv.includes('--no-live');

const issues = [];
const ok = [];
const fail = (area, msg) => issues.push(`[FAIL][${area}] ${msg}`);
const pass = (area, msg) => ok.push(`[PASS][${area}] ${msg}`);

function walkFiles(dir, exts, skipDirs = new Set(['node_modules', '.git', 'dist', 'android', 'apk', 'ota'])) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isDirectory()) {
      if (skipDirs.has(ent.name)) continue;
      out.push(...walkFiles(path.join(dir, ent.name), exts, skipDirs));
    } else if (!exts || exts.includes(path.extname(ent.name).toLowerCase())) {
      out.push(path.join(dir, ent.name));
    }
  }
  return out;
}

// 1. Audit source code (src/ + index.html + public/generator/index.html)
const codeFiles = [
  path.join(ROOT, 'index.html'),
  path.join(ROOT, 'public/generator/index.html'),
  ...walkFiles(path.join(ROOT, 'src'), ['.js', '.jsx', '.html']),
].filter((f) => fs.existsSync(f));

let domMediaTags = 0;
let directAudioCtor = 0;
let downloadLinks = 0;

for (const file of codeFiles) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('{/*')) return;
    if (/<(?:video|audio)\b/.test(line)) {
      domMediaTags++;
      fail('DOM-Media', `${rel}:${idx + 1} mengandung tag <video>/<audio> di DOM: ${trimmed.slice(0, 100)}`);
    }
    if (/\bnew\s+Audio\s*\(/.test(line)) {
      directAudioCtor++;
      fail('Audio-Ctor', `${rel}:${idx + 1} memakai new Audio(): ${trimmed.slice(0, 100)}`);
    }
    if (/\.download\s*=|<a\b[^>]*\bdownload\b|\bsaveAs\s*\(|setAttribute\(\s*['"]download['"]/i.test(line)) {
      downloadLinks++;
      fail('Zero-Download', `${rel}:${idx + 1} mengandung fitur download file: ${trimmed.slice(0, 100)}`);
    }
  });
}

if (!domMediaTags) pass('DOM-Media', `0 tag <video>/<audio> di DOM (${codeFiles.length} file dipindai).`);
if (!directAudioCtor) pass('Audio-Ctor', '0 pemanggilan new Audio() di src/.');
if (!downloadLinks) pass('Zero-Download', '0 link.download / <a download> di src/.');

// 2. Audit berkas media mentah di public/ (di luar public/apk/)
const forbiddenExts = new Set(['.wav', '.mp3', '.ogg', '.mp4', '.webm', '.bin']);
const publicFiles = walkFiles(path.join(ROOT, 'public'), null, new Set(['apk']));
const rawMediaHits = publicFiles.filter((f) => forbiddenExts.has(path.extname(f).toLowerCase()));
if (rawMediaHits.length > 0) {
  for (const f of rawMediaHits) {
    fail('Public-Media', `Berkas media mentah ditemukan di public/: ${path.relative(ROOT, f)}`);
  }
} else {
  pass('Public-Media', '0 berkas .wav/.mp3/.ogg/.mp4/.webm/.bin di public/ (di luar apk/).');
}

// 3. Audit Magic Bytes semua berkas .hxdat (wajib berheader HXVD\x01 atau HXAU\x01)
function detectRawMediaMagic(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) return 'MP4/MOV (ftyp)';
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'WebM/MKV (EBML)';
  if (buf[0] === 0x4f && buf[1] === 0x67 && buf[2] === 0x67 && buf[3] === 0x53) return 'OGG (OggS)';
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) return 'WAV/AVI (RIFF)';
  if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) return 'MP3 (ID3)';
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return 'MP3/AAC (MPEG sync)';
  if (buf[0] === 0x66 && buf[1] === 0x4c && buf[2] === 0x61 && buf[3] === 0x43) return 'FLAC (fLaC)';
  return null;
}

const hxdatFiles = publicFiles.filter((f) => f.toLowerCase().endsWith('.hxdat'));
let badMagic = 0;
for (const f of hxdatFiles) {
  const fd = fs.openSync(f, 'r');
  const head = Buffer.alloc(16);
  try {
    fs.readSync(fd, head, 0, 16, 0);
  } finally {
    fs.closeSync(fd);
  }
  const sig = detectRawMediaMagic(head);
  const isHx =
    head[0] === 0x48 &&
    head[1] === 0x58 &&
    (head[2] === 0x56 || head[2] === 0x41) &&
    (head[3] === 0x44 || head[3] === 0x55) &&
    head[4] === 0x01;
  if (sig || !isHx) {
    badMagic++;
    fail('Magic-Bytes', `${path.relative(ROOT, f)} tidak ter-masking HXVD/HXAU (${sig || 'header tidak valid'}).`);
  }
}
if (!badMagic) {
  pass('Magic-Bytes', `0 berkas .hxdat berheader media mentah (${hxdatFiles.length} berkas ter-masking HXVD/HXAU).`);
}

// 4. Audit firebase.json & vite.config.js headers
const fbRaw = fs.readFileSync(path.join(ROOT, 'firebase.json'), 'utf8');
const fb = JSON.parse(fbRaw);
const fbHeaders = fb?.hosting?.[0]?.headers || [];
const hasFbRule = fbHeaders.some(
  (h) =>
    String(h.source || '').includes('hxdat') &&
    (h.headers || []).some((kv) => kv.key.toLowerCase() === 'content-type' && kv.value.startsWith('text/plain')) &&
    (h.headers || []).some((kv) => kv.key.toLowerCase() === 'accept-ranges' && kv.value === 'none')
);
if (hasFbRule) pass('firebase.json', 'Header **/*.@(hxdat|binz) terkonfigurasi (text/plain + Accept-Ranges: none).');
else fail('firebase.json', 'Rule header **/*.@(hxdat|binz) belum lengkap di firebase.json.');

const viteSrc = fs.readFileSync(path.join(ROOT, 'vite.config.js'), 'utf8');
if (
  viteSrc.includes('text/plain; charset=x-user-defined') &&
  viteSrc.includes("'Accept-Ranges'") &&
  viteSrc.includes("'nosniff'")
) {
  pass('vite.config.js', 'Middleware dev/preview Anti-IDM aktif.');
} else {
  fail('vite.config.js', 'Middleware dev/preview Anti-IDM belum terkonfigurasi.');
}

// 5. Live HTTP header probe
if (!SKIP_LIVE && hxdatFiles.length > 0) {
  const sampleRel = '/' + path.relative(path.join(ROOT, 'public'), hxdatFiles[0]).replace(/\\/g, '/');
  try {
    const r = await fetch(`${LIVE_BASE}${sampleRel}`, {
      headers: { Accept: 'text/plain, */*;q=0.1' },
    });
    await r.body?.cancel();
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    const ar = (r.headers.get('accept-ranges') || '').toLowerCase();
    const cd = (r.headers.get('content-disposition') || '').toLowerCase();
    const nosniff = (r.headers.get('x-content-type-options') || '').toLowerCase();
    if (r.status !== 200) {
      fail('Live-HTTP', `${sampleRel} -> HTTP ${r.status}`);
    } else if (!ct.startsWith('text/plain')) {
      fail('Live-HTTP', `${sampleRel} -> Content-Type bukan text/plain (${ct})`);
    } else if (ar !== 'none') {
      fail('Live-HTTP', `${sampleRel} -> Accept-Ranges bukan none (${ar || 'kosong'})`);
    } else if (cd.includes('attachment')) {
      fail('Live-HTTP', `${sampleRel} -> Content-Disposition: attachment`);
    } else if (nosniff !== 'nosniff') {
      fail('Live-HTTP', `${sampleRel} -> X-Content-Type-Options bukan nosniff (${nosniff || 'kosong'})`);
    } else {
      pass('Live-HTTP', `${sampleRel} -> 200 OK | ct=${ct} | ranges=${ar} | nosniff`);
    }
  } catch (err) {
    console.log(`[INFO][Live-HTTP] Dev server ${LIVE_BASE} tidak terjangkau (${err.message}).`);
  }
}

for (const line of ok) console.log(line);
for (const line of issues) console.error(line);
console.log(`\nANTI-IDM AUDIT SUMMARY: ${ok.length} PASS, ${issues.length} FAIL`);
process.exitCode = issues.length > 0 ? 1 : 0;
