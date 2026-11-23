#!/usr/bin/env node
// Syntax-check every source file: the main process as CommonJS, the
// interface as ES modules. No dependencies, no build step.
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

for (const f of [...walk(path.join(root, 'src/main')), path.join(root, 'src/preload.js')]) if (f.endsWith('.js')) check(f, false);
for (const f of walk(path.join(root, 'src/renderer/js'))) if (f.endsWith('.js') && !f.endsWith('theme-boot.js')) check(f, true);
check(path.join(root, 'src/renderer/js/theme-boot.js'), false);

fs.rmSync(tmp, { recursive: true, force: true });
if (failed) process.exit(1);
console.log('✓ every source file parses');
