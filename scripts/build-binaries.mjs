#!/usr/bin/env node
// The two Go programs Tauri bundles next to the app (bundle.externalBin), for
// Apple silicon: cipid, the daemon (./daemon), and cipi-cli, at the version
// daemon/go.mod pins. Tauri expects them as <name>-<target triple>.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'src-tauri', 'binaries');
const triple = 'aarch64-apple-darwin';
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const env = { ...process.env, GOOS: 'darwin', GOARCH: 'arm64', CGO_ENABLED: '0' };
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', env, ...opts });

fs.mkdirSync(out, { recursive: true });

run('go', ['build', '-trimpath', '-ldflags', `-s -w -X main.Version=${version}`, '-o', path.join(out, `cipid-${triple}`), './cmd/cipid'], { cwd: path.join(root, 'daemon') });

// cipi-cli at the version cipid is built against.
const cli = execFileSync('go', ['list', '-m', '-f', '{{.Version}}', 'github.com/cipi-sh/cli'], { cwd: path.join(root, 'daemon'), env: process.env }).toString().trim();
const tmp = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR || '/tmp'), 'cipi-cli-'));
try {
  run('go', ['mod', 'init', 'build'], { cwd: tmp });
  run('go', ['get', `github.com/cipi-sh/cli@${cli}`], { cwd: tmp });
  run('go', ['build', '-trimpath', '-ldflags', `-s -w -X github.com/cipi-sh/cli/cmd.Version=${cli}`, '-o', path.join(out, `cipi-cli-${triple}`), 'github.com/cipi-sh/cli'], { cwd: tmp });
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`✓ cipid ${version} and cipi-cli ${cli} for ${triple} in src-tauri/binaries`);
