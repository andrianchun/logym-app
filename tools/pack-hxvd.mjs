#!/usr/bin/env node
// Mengemas semua video (.mp4 / .webm) di public/exercise-assets menjadi kontainer HXVD\x01 (.hxdat)
// agar tidak disadap IDM / grabber melalui magic bytes maupun ekstensi URL.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, '..', 'public', 'exercise-assets');

function isAlreadyPacked(buf) {
  if (!buf || buf.length < 9) return false;
  const isHxAu = buf[0] === 0x48 && buf[1] === 0x58 && buf[2] === 0x41 && buf[3] === 0x55 && buf[4] === 0x01;
  const isHxVd = buf[0] === 0x48 && buf[1] === 0x58 && buf[2] === 0x56 && buf[3] === 0x44 && buf[4] === 0x01;
  return isHxAu || isHxVd;
}

function packHxvdBuffer(rawBuf) {
  const seed = crypto.randomBytes(3);
  const [s0, s1, s2] = seed;
  const len = rawBuf.length;
  const out = Buffer.allocUnsafe(len + 8);
  out[0] = 0x48; // 'H'
  out[1] = 0x58; // 'X'
  out[2] = 0x56; // 'V'
  out[3] = 0x44; // 'D'
  out[4] = 0x01; // v1
  out[5] = s0;
  out[6] = s1;
  out[7] = s2;
  for (let i = 0; i < len; i++) {
    const mask = ((s0 + Math.imul(i, 31)) ^ s1 ^ (Math.imul(i >> 3, 17) + s2)) & 0xff;
    out[8 + i] = rawBuf[i] ^ mask;
  }
  return out;
}

function unpackHxvdBuffer(packedBuf) {
  const s0 = packedBuf[5];
  const s1 = packedBuf[6];
  const s2 = packedBuf[7];
  const len = packedBuf.length - 8;
  const out = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) {
    const mask = ((s0 + Math.imul(i, 31)) ^ s1 ^ (Math.imul(i >> 3, 17) + s2)) & 0xff;
    out[i] = packedBuf[8 + i] ^ mask;
  }
  return out;
}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

const allFiles = walkFiles(ASSETS_DIR);
let packedCount = 0;
let skippedCount = 0;

for (const fullPath of allFiles) {
  const ext = path.extname(fullPath).toLowerCase();
  if (!['.mp4', '.webm', '.hxdat'].includes(ext)) continue;

  const raw = fs.readFileSync(fullPath);
  if (ext === '.hxdat' && isAlreadyPacked(raw)) {
    skippedCount++;
    continue;
  }

  const targetPath =
    ext === '.hxdat'
      ? fullPath
      : path.join(path.dirname(fullPath), `${path.basename(fullPath, ext)}.hxdat`);

  const origHash = sha256(raw);
  const packed = packHxvdBuffer(raw);
  const verifyHash = sha256(unpackHxvdBuffer(packed));
  if (origHash !== verifyHash) {
    console.error(`[FAIL] SHA-256 mismatch pada ${fullPath}`);
    process.exit(1);
  }

  const tmpPath = `${targetPath}.tmp`;
  fs.writeFileSync(tmpPath, packed);
  fs.renameSync(tmpPath, targetPath);

  if (ext !== '.hxdat' && fs.existsSync(fullPath)) {
    fs.unlinkSync(fullPath);
  }
  packedCount++;
}

console.log(`pack-hxvd: ${packedCount} berkas dikemas ke HXVD v1 (.hxdat), ${skippedCount} sudah terkemas.`);
