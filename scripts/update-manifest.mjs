#!/usr/bin/env node
// The release side of the updater. release.yml runs it twice:
//
//   --check  --version 2.1.0
//       fails unless CHANGELOG.md has a "## [2.1.0]" section (before the build)
//   --version 2.1.0 --archive Cipi_2.1.0_aarch64.app.tar.gz --url https://… --out dist
//       writes dist/latest.json — what installed apps read to learn of the
//       version, with the archive's signature — and dist/notes.md, the
//       release notes of the GitHub release (the same section).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The body of the "## [version]" section of a changelog, or null. */
export function notesFor(changelog, version) {
  const lines = String(changelog).split('\n');
  const start = lines.findIndex((l) => l.startsWith(`## [${version}]`));
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  if (end < 0) end = lines.length;
  // Link references at the bottom ("[2.1.0]: https://…") are not notes.
  return lines.slice(start + 1, end).filter((l) => !/^\[[^\]]+\]:\s/.test(l)).join('\n').trim();
}

/** latest.json, in the format of Tauri's updater (static JSON). */
export function manifest({ version, notes, signature, url, date = new Date() }) {
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`Not a version: ${version}`);
  if (!signature || !signature.trim()) throw new Error('The archive has no signature: was TAURI_SIGNING_PRIVATE_KEY set?');
  if (!/^https:\/\//.test(url)) throw new Error(`The archive URL must be https: ${url}`);
  return {
    version,
    notes,
    pub_date: new Date(date).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    platforms: {
      'darwin-aarch64': { signature: signature.trim(), url },
    },
  };
}

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[a.slice(2)] = true;
    else out[a.slice(2)] = argv[++i];
  }
  return out;
}

function main() {
  const a = args(process.argv.slice(2));
  const version = String(a.version || JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version);
  const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
  const notes = notesFor(changelog, version);
  if (notes === null || notes === '') {
    console.error(`CHANGELOG.md has no "## [${version}]" section: write what is new in ${version} before releasing it.`);
    process.exit(1);
  }
  if (a.check) {
    console.log(`✓ CHANGELOG.md has the notes of ${version}`);
    return;
  }
  const archive = String(a.archive || '');
  const signature = fs.readFileSync(archive + '.sig', 'utf8');
  const out = String(a.out || '.');
  fs.mkdirSync(out, { recursive: true });
  const latest = manifest({ version, notes, signature, url: String(a.url || '') });
  fs.writeFileSync(path.join(out, 'latest.json'), JSON.stringify(latest, null, 2) + '\n');
  fs.writeFileSync(path.join(out, 'notes.md'), notes + '\n');
  console.log(`✓ latest.json and notes.md of ${version} in ${out}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
