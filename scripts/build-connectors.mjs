#!/usr/bin/env node
// The connectors (cipi/connectors, in cipi-sh/gui's packages/connectors) with
// their dependencies, into src-tauri/resources/connectors — bundled in the
// app and run by cipid on the PHP of the local environment.
//
// The commit is pinned in package.json ("cipi.connectors"); CIPI_GUI_DIR
// builds from a local checkout of cipi-sh/gui instead.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const ref = (pkg.cipi || {}).connectors;
const out = path.join(root, 'src-tauri', 'resources', 'connectors');
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', ...opts });

let source = process.env.CIPI_GUI_DIR;
let tmp = null;
if (!source) {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cipi-gui-'));
  run('git', ['init', '-q', tmp]);
  run('git', ['-C', tmp, 'fetch', '-q', '--depth', '1', 'https://github.com/cipi-sh/gui.git', ref]);
  run('git', ['-C', tmp, 'checkout', '-q', 'FETCH_HEAD']);
  source = tmp;
}

try {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  fs.cpSync(path.join(source, 'packages', 'connectors'), out, { recursive: true });
  run('composer', ['install', '--no-dev', '--no-interaction', '--no-progress', '--prefer-dist', '--optimize-autoloader'], { cwd: out });
  console.log(`✓ connectors (${process.env.CIPI_GUI_DIR ? 'local checkout' : ref.slice(0, 12)}) in src-tauri/resources/connectors`);
} finally {
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
}
