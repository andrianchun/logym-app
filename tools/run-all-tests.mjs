#!/usr/bin/env node
// ============================================================================
// LOGYM — Unified Automated Regression & Invariant Test Runner
// Menjalankan audit invarian sinkronisasi, audit Anti-IDM (statis),
// serta seluruh unit test di src/utils/*.test.mjs.
// Jalankan: npm test
// ============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const runNode = (relPath, extraArgs = []) => {
  const full = path.join(ROOT, relPath);
  console.log(`\n==> Running ${relPath} ${extraArgs.join(' ')}`.trim());
  execFileSync(process.execPath, [full, ...extraArgs], { cwd: ROOT, stdio: 'inherit' });
};

runNode('tools/audit-sync-invariants.mjs');
runNode('tools/audit-anti-idm.mjs', ['--no-live']);

const testFiles = fs
  .readdirSync(path.join(ROOT, 'src/utils'))
  .filter((f) => f.endsWith('.test.mjs'))
  .sort();

for (const file of testFiles) {
  runNode(path.posix.join('src/utils', file));
}

console.log(`\nALL CHECKS PASSED (${testFiles.length} unit suites + 2 invariant audits).`);
