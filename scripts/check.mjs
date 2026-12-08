#!/usr/bin/env node
// Syntax-check the interface: ES modules, no dependencies, no build step.
// The daemon (Go) and the window (Rust) are checked by their compilers.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cipi-check-'));
let failed = 0;

const check = (file, asModule) => {
  let target = file;
  if (asModule) {
    target = path.join(tmp, path.relative(root, file).replace(/[\\/]/g, '_') + '.mjs');
    fs.copyFileSync(file, target);
  }
  const r = spawnSync(process.execPath, ['--check', target], { encoding: 'utf8' });
  if (r.status !== 0) {
    failed++;
    console.error(`✗ ${path.relative(root, file)}\n${r.stderr}`);
  }
};

for (const f of walk(path.join(root, 'src/renderer/js'))) if (f.endsWith('.js') && !f.endsWith('theme-boot.js')) check(f, true);
for (const f of walk(path.join(root, 'scripts'))) if (f.endsWith('.mjs')) check(f, false);
const boot = path.join(tmp, 'theme-boot.cjs');
fs.copyFileSync(path.join(root, 'src/renderer/js/theme-boot.js'), boot);
check(boot, false);

fs.rmSync(tmp, { recursive: true, force: true });
if (failed) process.exit(1);
console.log('✓ every source file parses');
